# 安装与使用 / Installation

1. 在 iPhone 安装 Scriptable（https://scriptable.app/）。
2. 打开仓库根目录的 MSN-Weather.js，下载 Raw 文件或复制全部脚本。Scriptable 新建脚本，命名 MSN-Weather，粘贴保存。JS 内容可作为文本打开后复制。
3. 在 App 内运行一次，允许所需位置权限（仅自动定位需要）。如果网络无法访问 MSN，检查网络；不要更换气象源。
4. 长按主屏幕 → 添加 Scriptable 小组件 → 编辑小组件 → Script 选择 MSN-Weather。
5. 设置 Parameter（见下表）。若有 When Interacting 选 Run Script。点击组件进入详情；设置中可预览小中大、控制动画、检查缓存、导出诊断。
6. 更新时先通过 Scriptable 复制脚本留备份，再在原脚本中替换新版全文。无需重新添加小组件。不要同时让两个版本在桌面运行。历史版本可在 history 中查看；回退可能遇到新旧缓存格式差异，先备份。

| Parameter | 效果 |
|---|---|
| 留空 / auto | 自动定位 |
| fixed | 北京城市级示例 |
| 北京 / Shanghai | 地名搜索 |
| 39.9042,116.4074 | 纬度、经度 |
| place=北京;view=rain | 降水组件 |
| place=北京;view=days | 多日预报 |
| place=北京;view=detail | 详细组件 |

地名无法解析时，请输入坐标。公开版默认关闭公共 Nominatim；地理编码适配只在具备授权并满足服务规则时自行配置。

历史天气仅从服务提供的历史及脚本成功刷新积累的采样取得。没有数据时显示 —。关闭动画可减少绘制开销。缓存在 20MB 目标下自动维护；设置、上次定位和导出文件独立保存。iOS 决定实际运行时刻，不能立即强制桌面重绘。

English: install Scriptable, paste the full script, choose it in a Scriptable widget and optionally set one of the parameters above. Update the existing script after backing it up. The weather service and iOS background scheduling are outside the project's control.
