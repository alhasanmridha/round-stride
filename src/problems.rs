use rand::prelude::IndexedRandom;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::LazyLock};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Case {
    pub input: String,
    pub expected: String,
}
#[derive(Deserialize, Serialize)]
pub struct Problem {
    pub id: String,
    pub minutes: i16,
    pub title: String,
    pub statement: String,
    pub input: String,
    pub output: String,
    pub constraints: String,
    pub samples: Vec<Case>,
    #[serde(skip_serializing)]
    pub hints: Vec<String>,
    #[serde(skip_serializing)]
    pub followup: String,
}
pub static POOL: LazyLock<Vec<Problem>> =
    LazyLock::new(|| serde_json::from_str(include_str!("../content/problems.json")).unwrap());
pub type Cases = HashMap<String, Vec<Case>>;

pub fn get(id: &str) -> &'static Problem {
    POOL.iter()
        .find(|p| p.id == id)
        .expect("Keep all assigned problem versions")
}

pub fn choose(minutes: i16, recent: &[String]) -> &'static Problem {
    let pool: Vec<_> = POOL.iter().filter(|p| p.minutes == minutes).collect();
    let skip = (recent.len() % pool.len()).max(1);
    let available = pool
        .into_iter()
        .filter(|p| !recent.iter().take(skip).any(|s| s == &p.id))
        .collect::<Vec<_>>();
    available.choose(&mut rand::rng()).unwrap()
}

pub fn starter(language: &str) -> Option<&'static str> {
    Some(match language {
        "python" => {
            "import sys\n\n\ndef main():\n    # Read from standard input and print your answer.\n    data = sys.stdin.read().split()\n\n\nif __name__ == \"__main__\":\n    main()\n"
        }
        "cpp" => {
            "#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // Read from cin and write to cout.\n    return 0;\n}\n"
        }
        "java" => {
            "import java.io.*;\nimport java.util.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader input = new BufferedReader(new InputStreamReader(System.in));\n        // Read the input and print your answer.\n    }\n}\n"
        }
        "kotlin" => {
            "fun main() {\n    val input = System.\x60in\x60.bufferedReader()\n    // Read the input and print your answer.\n}\n"
        }
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotate_each_pool() {
        for m in [30, 45] {
            let mut recent = vec![];
            for _ in 0..20 {
                let p = choose(m, &recent);
                assert_eq!(p.minutes, m);
                assert!(
                    !recent
                        .iter()
                        .take((recent.len() % 5).max(1))
                        .any(|s| s == &p.id)
                );
                recent.insert(0, p.id.clone());
                assert!(serde_json::to_value(p).unwrap().get("hints").is_none());
            }
        }
    }
}
