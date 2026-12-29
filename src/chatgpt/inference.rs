use super::*;

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Failure {
    Limit,
    Reconnect,
    Restricted,
    Unavailable,
    Invalid,
}
impl Failure {
    fn classify(status: u16, body: &Value) -> Self {
        let code = body
            .pointer("/response/error/code")
            .or_else(|| body.pointer("/error/code"))
            .unwrap_or(&body["code"])
            .as_str();
        match code {
            Some("subscription_sharing_usage_limit_exceeded") => Self::Limit,
            Some(
                "subscription_sharing_usage_unavailable" | "subscription_sharing_user_unavailable",
            ) => Self::Unavailable,
            Some(
                "subscription_sharing_user_not_eligible"
                | "subscription_sharing_unsupported_capability"
                | "subscription_sharing_route_not_supported"
                | "chatpass_v2_scope_not_authorized"
                | "chatpass_v2_invalid_authorization_context",
            ) => Self::Restricted,
            _ if status == 401 => Self::Reconnect,
            _ if status == 403 => Self::Restricted,
            _ => Self::Unavailable,
        }
    }
    pub fn message(self) -> &'static str {
        match self {
            Self::Limit => "ChatGPT usage limit reached. Check Manage usage before retrying.",
            Self::Reconnect => SIGN_IN.1,
            Self::Restricted => {
                "ChatGPT plan access is restricted for this account, workspace or request."
            }
            Self::Unavailable => "ChatGPT is temporarily unavailable.",
            Self::Invalid => "ChatGPT did not return a complete, valid response.",
        }
    }
}
impl From<reqwest::Error> for Failure {
    fn from(_: reqwest::Error) -> Self {
        Self::Unavailable
    }
}
impl From<Failure> for Error {
    fn from(f: Failure) -> Self {
        let code = match f {
            Failure::Limit => StatusCode::TOO_MANY_REQUESTS,
            Failure::Reconnect => StatusCode::UNAUTHORIZED,
            Failure::Restricted => StatusCode::FORBIDDEN,
            _ => StatusCode::SERVICE_UNAVAILABLE,
        };
        Error(code, f.message())
    }
}
async fn admitted(r: reqwest::Response) -> Result<reqwest::Response, Failure> {
    let status = r.status();
    if status.is_success() {
        return Ok(r);
    }
    Err(Failure::classify(
        status.as_u16(),
        &r.json().await.unwrap_or(Value::Null),
    ))
}

impl Client {
    pub async fn respond(
        &self,
        owner: Uuid,
        id: Uuid,
        instructions: &str,
        context: Value,
    ) -> Result<String, Failure> {
        let token = self.access(owner, id).await?;
        #[cfg(test)]
        let api = self.api.as_str();
        #[cfg(not(test))]
        let api = RESOURCE;
        let models: Value = admitted(
            self.http
                .get(format!("{api}/models"))
                .bearer_auth(&token)
                .timeout(Duration::from_secs(10))
                .send()
                .await?,
        )
        .await?
        .json()
        .await?;
        let slug = models["models"]
            .as_array()
            .and_then(|rows| rows.iter().find(|m| m["visibility"] == "list"))
            .and_then(|m| m["slug"].as_str())
            .ok_or(Failure::Restricted)?;
        let mut response = admitted(
            self.http
                .post(format!("{api}/responses"))
                .bearer_auth(token)
                .json(
                    &json!({"model":slug,"stream":true,"store":false,"instructions":instructions,
                "input":[{"role":"user","content":context.to_string()}]}),
                )
                .send()
                .await?,
        )
        .await?;
        let mut events = Events::default();
        while let Some(data) = response.chunk().await? {
            if let Some(reply) = events.feed(&data)? {
                return Ok(reply);
            }
        }
        Err(Failure::Invalid)
    }
}

// A transport chunk can end inside a UTF-8 character, a line, or an event.
// A partial delta is never a successful answer, even when the stream closes cleanly.
#[derive(Default)]
struct Events {
    line: Vec<u8>,
    data: Vec<u8>,
    text: String,
}
impl Events {
    fn feed(&mut self, bytes: &[u8]) -> Result<Option<String>, Failure> {
        for &b in bytes {
            if b != b'\n' {
                self.line.push(b);
                if self.line.len() > 2_000_000 {
                    return Err(Failure::Invalid);
                }
                continue;
            }
            if self.line.last() == Some(&b'\r') {
                self.line.pop();
            }
            if self.line.is_empty() && !self.data.is_empty() {
                let event: Value =
                    serde_json::from_slice(&self.data).map_err(|_| Failure::Invalid)?;
                self.data.clear();
                match event["type"].as_str() {
                    Some("response.output_text.delta") => {
                        self.text
                            .push_str(event["delta"].as_str().ok_or(Failure::Invalid)?);
                        if self.text.len() > 65536 {
                            return Err(Failure::Invalid);
                        }
                    }
                    Some("response.failed" | "error") => return Err(Failure::classify(0, &event)),
                    Some("response.incomplete") => return Err(Failure::Invalid),
                    Some("response.completed") => {
                        if self.text.is_empty()
                            && let Some(items) = event["response"]["output"].as_array()
                        {
                            for item in items.iter().filter(|it| it["type"] == "message") {
                                if let Some(content) = item["content"].as_array() {
                                    for part in
                                        content.iter().filter(|p| p["type"] == "output_text")
                                    {
                                        self.text.push_str(part["text"].as_str().unwrap_or(""));
                                    }
                                }
                            }
                        }
                        let text = self.text.trim();
                        if text.is_empty() || text.len() > 65536 {
                            return Err(Failure::Invalid);
                        }
                        return Ok(Some(text.to_owned()));
                    }
                    _ => {}
                }
            } else if let Some(data) = self.line.strip_prefix(b"data:") {
                self.data.extend_from_slice(data);
                self.data.push(b'\n');
                if self.data.len() > 2_000_000 {
                    return Err(Failure::Invalid);
                }
            }
            self.line.clear();
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn split_and_interrupted_events() {
        let mut e = Events::default();
        for byte in
            "data: {\"type\":\"response.output_text.delta\",\"delta\":\"café\"}\r\n\r\n".as_bytes()
        {
            assert_eq!(e.feed(&[*byte]), Ok(None))
        }
        assert_eq!(
            e.feed(b"data: {\"type\":\"response.completed\"}\n\n"),
            Ok(Some("café".into()))
        );
        assert_eq!(
            Events::default().feed(b"data: {\"type\":\"response.incomplete\"}\n\n"),
            Err(Failure::Invalid)
        );
        assert_eq!(Events::default().feed(b"data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"subscription_sharing_usage_limit_exceeded\"}}}\n\n"),Err(Failure::Limit));
        assert_eq!(
            Failure::classify(429, &json!({"detail":"rate limit"})),
            Failure::Unavailable
        );
    }
}
