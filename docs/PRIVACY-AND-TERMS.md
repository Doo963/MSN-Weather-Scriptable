# 隐私、第三方服务及发布审计 / Privacy and third-party terms

## 数据流
GPS 经用户允许获取。地点搜索词、经纬度按功能请求发送到 MSN；可由用户配置的地理编码服务仅用于地名解析。服务方可能记录网络信息。脚本没有项目自建遥测服务器。收藏、定位、天气及缓存保存在 Scriptable 的本地文档目录。诊断文件由用户主动导出；分享前请自行检查。

## 权利边界
- Microsoft Services Agreement, Bing and MSN: https://www.microsoft.com/en-US/servicesagreement 。服务资料通常仅授权个人非商业用途，其他复制、分发或用于自建产品的权利需另有授权或适用法律依据。此脚本解析网页内嵌状态，未确认 Microsoft 对这一集成提供正式 API 授权。发布代码不自动产生访问服务或再分发内容的许可。不要将其用作批量采集、商业服务或安全关键用途。
- Nominatim usage policy: https://operations.osmfoundation.org/policies/nominatim/ 。公共服务需要识别客户端、归属署名、缓存及应用级总量限制。公开版将公共端点置空，避免默认使用公共实例；保留适配器。自行部署或采用获授权服务需遵守相应规则。如用 OSM 数据，应保留 © OpenStreetMap contributors 和适用 ODbL 条件。
- Scriptable documentation: https://docs.scriptable.app/ 。此仓库不会分发 Scriptable 本体或系统资源。
- MIT 仅覆盖有权授权的原创代码及文档，第三方数据、服务、商标与素材均不包含。MSN 名称用于识别所接入的服务。本项目非官方。许可与公开发布仍需由项目所有者确认。

## 公开范围与测试
- 仅源码、去私人默认位置的历史源码、原创中英文本、测试代码、独立构造的合成测试生成器及 CI。
- 原始 MSN HTML、OSM 返回数据、测试现场截图、真实定位/收藏、诊断与缓存、录屏、原始私有文档均排除。
- 静态检查未发现已知形式的账号密码、API 密钥、GitHub token 或私钥。静态扫描不是完整安全证明。早期源码原文件保留在原工作区，history 为经过公开版清理的快照。
- 本次检查日期 2026-12-19。服务条款可能变化，具体网页集成是否获得授权仍未验证。
