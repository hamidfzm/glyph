//! What every download the backend makes shares.

use tauri_plugin_http::reqwest;

/// Send `request` and read the reply into memory, refusing a failed status and
/// a body over `cap` bytes as it streams.
pub(crate) async fn fetch_capped(
    request: reqwest::RequestBuilder,
    cap: usize,
) -> Result<Vec<u8>, String> {
    let mut response = request
        .send()
        .await
        .map_err(|e| format!("download failed: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("download failed: {}", response.status()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("download failed: {e}"))?
    {
        if bytes.len() + chunk.len() > cap {
            return Err(format!(
                "download of {} exceeds the size limit",
                response.url()
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::plugins::test_support::{ok, LocalServer};

    #[tokio::test]
    async fn accepts_a_body_at_the_cap_and_refuses_one_byte_more() {
        let server = LocalServer::bind();
        let url = format!("{}/body", server.url());
        server.serve(vec![("/body", ok(b"glyph".to_vec()))]);
        let client = reqwest::Client::new();

        assert_eq!(fetch_capped(client.get(&url), 5).await.unwrap(), b"glyph");
        let refused = fetch_capped(client.get(&url), 4).await.unwrap_err();
        assert!(refused.contains("size limit"), "{refused}");
    }
}
