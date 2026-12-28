use crate::App;
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{process::Stdio, time::Duration};
use tokio::{
    io::AsyncWriteExt,
    process::Command,
    time::{sleep, timeout},
};

#[derive(Serialize, Deserialize, Debug)]
pub struct Outcome {
    pub status: String,
    pub stdout: String,
    pub stderr: String,
}
impl Outcome {
    fn verdict(&mut self, expected: Option<&str>) {
        if self.status == "completed"
            && let Some(answer) = expected
        {
            self.status = if self.stdout.split_whitespace().eq(answer.split_whitespace()) {
                "passed"
            } else {
                "wrong_answer"
            }
            .into();
        }
    }
}

pub struct Judge {
    pub url: String,
    pub token: String,
    pub ids: [i64; 4],
}
impl Judge {
    async fn execute(
        &self,
        http: &reqwest::Client,
        lang: &str,
        source: &str,
        input: &str,
    ) -> Result<Outcome> {
        let idx = ["cpp", "python", "java", "kotlin"]
            .iter()
            .position(|s| *s == lang)
            .unwrap();
        let response: Value = http
            .post(format!("{}/submissions?wait=false", self.url))
            .header("X-Auth-Token", &self.token)
            .json(
                &json!({"language_id":self.ids[idx],"source_code":source,"stdin":input,
            "cpu_time_limit":4,"wall_time_limit":10,"memory_limit":524288,"max_file_size":64,
            "max_processes_and_or_threads":64,"enable_network":false}),
            )
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let token = response["token"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("missing submission"))?;
        loop {
            sleep(Duration::from_millis(600)).await;
            let result: Value = http
                .get(format!("{}/submissions/{}", self.url, token))
                .header("X-Auth-Token", &self.token)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            let status = match result["status"]["id"].as_i64() {
                Some(1 | 2) => continue,
                Some(3) => "completed",
                Some(4) => "wrong_answer",
                Some(5) => "time_limit",
                Some(6) => "compile_error",
                Some(7..=12 | 14) => "runtime_error",
                _ => anyhow::bail!("execution service failed"),
            };
            let field = |key: &str| {
                result[key]
                    .as_str()
                    .unwrap_or("")
                    .chars()
                    .take(16384)
                    .collect::<String>()
            };
            return Ok(Outcome {
                status: status.into(),
                stdout: field("stdout"),
                stderr: field("compile_output") + &field("stderr"),
            });
        }
    }
}

async fn docker(language: &str, source: &str, input: &str) -> Result<Outcome> {
    let mut child = Command::new("docker")
        .args([
            "run",
            "--rm",
            "--pull=never",
            "-i",
            "--network=none",
            "--read-only",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--pids-limit=96",
            "--memory=768m",
            "--memory-swap=768m",
            "--cpus=1",
            "--ulimit",
            "fsize=16777216:16777216",
            "--user=65534:65534",
            "--tmpfs",
            "/tmp:rw,exec,nosuid,nodev,size=128m,mode=1777",
            "better-prep-runner:dev",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let payload = serde_json::to_vec(&json!({"language":language,"source":source,"input":input}))?;
    child.stdin.take().unwrap().write_all(&payload).await?;
    let output = child.wait_with_output().await?;
    ensure!(output.status.success(), "local sandbox failed");
    Ok(serde_json::from_slice(&output.stdout)?)
}

pub async fn run(
    app: &App,
    lang: &str,
    source: &str,
    input: &str,
    expected: Option<&str>,
) -> Outcome {
    let _permit = app.slots.acquire().await.unwrap();
    let result = timeout(Duration::from_secs(35), async {
        match &app.judge {
            Some(judge) => judge.execute(&app.http, lang, source, input).await,
            None => docker(lang, source, input).await,
        }
    })
    .await;
    let mut output = result.ok().and_then(Result::ok).unwrap_or_else(|| Outcome {
        status: "unavailable".into(),
        stdout: String::new(),
        stderr: "Execution service unavailable. Please try again.".into(),
    });
    output.verdict(expected);
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn check_tokens_only_for_samples() {
        let mut x = Outcome {
            status: "completed".into(),
            stdout: "  0  \n 1\n".into(),
            stderr: String::new(),
        };
        x.verdict(None);
        assert_eq!(x.status, "completed");
        x.verdict(Some("0 1"));
        assert_eq!(x.status, "passed");
        x.status = "compile_error".into();
        x.verdict(Some("0 1"));
        assert_eq!(x.status, "compile_error");
    }
    #[tokio::test]
    #[ignore = "requires locally built Docker image"]
    async fn compiled_programs() {
        for (lang, source) in [
            ("python", "print(int(input()) + 1)"),
            (
                "cpp",
                "#include<iostream>\nint main(){int x;std::cin>>x;std::cout<<x+1;}",
            ),
            (
                "java",
                "public class Main {public static void main(String[] args){System.out.println(new java.util.Scanner(System.in).nextInt()+1);}}",
            ),
            ("kotlin", "fun main(){println(readLine()!!.toInt()+1)}"),
        ] {
            let start = std::time::Instant::now();
            let output = docker(lang, source, "41\n").await.unwrap();
            println!("{lang} {:?}", start.elapsed());
            assert_eq!(output.stdout.trim(), "42", "{lang} {output:?}");
        }
    }
}
