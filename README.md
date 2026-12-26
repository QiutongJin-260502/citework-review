# 引文核对 · Citework

[打开工作台](https://citework-paper-review.cherishedshortbread256.chatgpt.site/)　·　[直接试 DeePMD-kit v2](https://citework-paper-review.cherishedshortbread256.chatgpt.site/?paper=materials)

写综述时，原文说两者相关，草稿却写成了一项干预能带来改善。点一下这句话，对照作者给出的限制条件，决定怎么改，最后把正文和依据分别交给合作者。

![核对结果，左侧为两句可编辑的综述，右侧标出论文第 6 页的因果限制](docs/review.png)

## 试两组对照

| 公开论文 | 先查这一句 | 改成这样再查 | 对照位置 |
| --- | --- | --- | --- |
| [睡眠规律性与学业表现](https://citework-paper-review.cherishedshortbread256.chatgpt.site/) | 在这组学生中，作息规律性与绩点呈正相关。 | 只要固定作息，就能提高学生的绩点。 | [PDF 第 6 页](web/papers/sleep.pdf#page=6)，作者明确说明无法推断因果。 |
| [DeePMD-kit v2](https://citework-paper-review.cherishedshortbread256.chatgpt.site/?paper=materials) | 在该基准中，带类型嵌入的注意力模型在 GPU 上训练更快。 | 在 CPU 上也有同样的训练加速。 | [PDF 第 17 页](web/papers/materials.pdf#page=17)，作者区分了 GPU 和 CPU 的测试结果。 |

点击示例中的任一句，首次会在线核对这段文字。再点另一句，查看同段里的另一条证据。直接改正文后，用 **Ctrl + Enter** 重查光标所在的句子。模型和选取的补充依据可能随请求变化。

## 核对自己的文字

1. **新建核对**。粘贴一段公开的综述和参考文献原文，或导入有文本层的公开 PDF。填入该文献在正文中的编号。
2. **逐句查证**。查看高亮原文、上下文和页码。原文不足时标为需复核。含多个引文编号的句子仍保留其他文献待查提示。
3. **由作者取舍**。可以替换、保留、撤销或直接重写。用“查找并手选依据”可选一至两句原文，记录自己的判断和备注，无需调用模型。更换文献时留存原稿，在副本上重新核对。
4. **导出**。正文可复制或下载为 TXT。Markdown 核对单包含稿件、未解决的疑点、原文依据、页码或段号，以及修改与取舍记录。

## 数据与适用范围

- 无需注册或配置密钥。浏览器通过 [Kilo Gateway 匿名访问](https://kilo.ai/docs/gateway/authentication)调用 [Auto Free](https://kilo.ai/docs/getting-started/using-kilo-for-free)。免费模型按可用性路由，受网络和频率限制。接口不可用时仍能手选原句和导出。
- **在线核对仅用于公开资料。** 待核句、文献题名和提取的原文会发给 Kilo 及上游模型供应商。请勿提交未发表研究、个人信息或受限材料。自有材料首次发送前会提示确认。
- 草稿、抽取的文本和核对记录保存在当前浏览器。原始 PDF 文件留在本机，刷新后可重新关联原文件。可在页面底部的“使用与隐私”里清除记录。
- 一次核对一篇，每批最多 12 句。文本 PDF 限 20 MB、80 页，文献文本约 7 万字符。超长文献可粘贴相关章节。扫描件需先做文字识别。公式、图表、分栏及跨页文本可能提取不完整，重要数字请回看原页。

## 实现与验证

[原文索引及模型调用](web/inference.mjs)将句子编号后交给模型，要求返回判断、原句编号、理由和建议。网页用编号从文献文本取回引文。没有有效编号的肯定或否定结论会降为需复核。原句能定位仍不保证推论正确，留给作者核实。

[编辑与人工核对](web/app.mjs) · [PDF 提取](web/import/filekit.js) · [核对单导出](web/report.mjs) · [离线测试](test/citework.test.mjs)

网页由静态文件组成。开发预览可在仓库根目录执行以下命令，然后访问 [本地页面](http://127.0.0.1:8080)。

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory web
```

使用 Node.js 22 或更高版本执行 `node --test`。测试不调用外部模型。

## 文献与许可

- Phillips, A. J. K. 等（2017）. [Irregular sleep/wake patterns are associated with poorer academic performance and delayed circadian and sleep/wake timing](https://doi.org/10.1038/s41598-017-03171-4). *Scientific Reports*, 7, 3216.
- Zeng, J. 等（2023）. [DeePMD-kit v2: A software package for deep potential models](https://doi.org/10.1063/5.0155600). *The Journal of Chemical Physics*, 159, 054801.

两篇论文按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可使用，另有标注的材料除外。保留原 PDF。网页文本按页整理，修复部分断行并加高亮，略去部分图表、公式和参考文献。PDF 解析使用 [PDF.js](web/import/pdfjs/LICENSE)，相关字库和字符映射许可随文件保留。
