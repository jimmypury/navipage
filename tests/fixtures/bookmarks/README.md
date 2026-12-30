# 书签导入测试样例

本目录所有 HTML 都是**手工编写的模拟样例，不是真实浏览器导出的文件**。
它们只复现 Chrome、Edge、Firefox 的 Netscape 书签 HTML 结构差异，用于离线测试
解析、去重、预览和安全性，不包含任何真实站点、个人目录、账号、令牌或内嵌图标数据。
所有域名均使用 `example.com`、`example.org`、`example.net`、`example.invalid` 等保留域名。

| 文件 | 用途 |
| --- | --- |
| `chrome.html` | 模拟 Chrome 导出：根书签、三层嵌套、重名目录、名称含 ` / ` 的目录、HTML 实体、空标题，以及脚本地址、相对地址、带凭据地址、空地址等无效项 |
| `edge.html` | 模拟 Edge / Chromium 风格：省略可选的 `</H3>`、`</DT>`、`</A>` 闭合标签，`H3` 后直接跟 `DL`，无引号 `HREF`，`DD` 描述节点 |
| `firefox.html` | 模拟 Firefox 导出：`Bookmarks Toolbar` 顶层目录、`DD` 描述、`ICON` 数据、`TAGS` 属性、匿名和空标题文件夹、统一主机名与默认端口的重复地址 |
| `duplicate-sample.html` | 复现设计文档 §6.2 的五条记录示例：已存在 1、待新增 2、本批重复 1、无效 1 |
| `hostile.html` | 夹带 `SCRIPT`、`STYLE`、`IFRAME`、远程图片和事件属性的离线样例，用于证明解析器不执行脚本、不插入 HTML、不加载任何资源，并拒绝不安全协议 |

样例含义与预期统计写在各文件的注释中；测试见 `tests/bookmarks.test.mjs`。
更新浏览器真实导出样例时，必须先移除私人站点、令牌、个人目录和内嵌图标，
并在文件头和本文件明确标注来源与脱敏日期。
