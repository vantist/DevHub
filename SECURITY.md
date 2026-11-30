# 安全性政策｜Security Policy

## 支援的版本

只支援最新釋出的版本（見 [Releases](https://github.com/vantist/DevHub/releases)）。弱點修正會放進新版本，不會回補舊版；請先升級到最新版再確認問題是否仍存在。

## 回報弱點

**請不要用公開的 Issue 或 Pull Request 回報安全問題。** 請使用 GitHub 的私下回報：

1. 開啟 [Security 分頁的 Advisories](https://github.com/vantist/DevHub/security/advisories)。
2. 按 **Report a vulnerability**，填寫影響範圍、重現步驟與版本。

請避免在回報中附上真實的 token、憑證或個人資料。確認收到後會盡快評估與回覆；修正釋出後，會在 Release 說明與 CHANGELOG 中註明（回報者同意時一併致謝）。

devhub 只在本機運作（管理 API 預設只接受 127.0.0.1），處理的敏感資料包含 DNS 供應商 token、憑證私鑰與管理 API token；與這些相關的問題特別歡迎回報。

## Supported versions

Only the latest release is supported (see [Releases](https://github.com/vantist/DevHub/releases)). Fixes ship in a new release and are not backported; please upgrade and confirm the issue still reproduces.

## Reporting a vulnerability

**Please do not report security issues in public issues or pull requests.** Use GitHub private vulnerability reporting:

1. Open the [Advisories page](https://github.com/vantist/DevHub/security/advisories) under the Security tab.
2. Click **Report a vulnerability** and describe the impact, steps to reproduce and affected version.

Do not include real tokens, certificates or personal data in the report. You will get an acknowledgement and an assessment as soon as possible; once a fix is released it is noted in the release notes and the CHANGELOG (with credit if you agree).

devhub runs locally only (the management API accepts 127.0.0.1 by default) and handles DNS-provider tokens, certificate private keys and the management API token, so reports in those areas are especially welcome.
