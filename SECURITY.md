# Security policy

API Pulse makes outbound requests to explicitly configured HTTP and HTTPS URLs and reports only status, timing, and a generic failure reason.

Use GitHub's private vulnerability reporting for server-side request-forgery concerns, unintended credential forwarding, response-data leakage, or denial-of-service configuration. Redact private hostnames and tokens from reports.

The tool does not add authentication headers. Keep secrets outside the JSON configuration.
