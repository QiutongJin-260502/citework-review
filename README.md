# Citework · 引文核对

[打开工作台](https://citework-paper-review.cherishedshortbread256.chatgpt.site/)　·　[核对一句里的两项断言](https://citework-paper-review.cherishedshortbread256.chatgpt.site/?paper=mixed)　·　[对照 DeePMD 的原表](https://citework-paper-review.cherishedshortbread256.chatgpt.site/?paper=materials)　·　[查看评测](eval/README.md)

一篇论文可以支持一句话的前半句，却无法支持后半句。Citework 让写综述的人保留有出处的数据，只改越过证据的几个字。

![一句话中，前半句的数据保留，后半句的因果推断需要修改。](docs/review.png)

## 三次点击能查清什么

1. **同一段，换一个动词。** 在[第一份稿件](https://citework-paper-review.cherishedshortbread256.chatgpt.site/)中分别点两句话。论文第 6 页先报告睡眠规律性与绩点正相关，紧接着指出无法确定因果。选中“锁定本段”，可以把第二句改成“这也排除了作息规律影响成绩的可能”，只让模型用这段话再核对。无法确认一种影响，同样无法排除它。
2. **一句话，两个出处。** [复合句](https://citework-paper-review.cherishedshortbread256.chatgpt.site/?paper=mixed)里的 59 人和 r = 0.37 来自第 4 页，因果限制在第 6 页。点正文不同部分或“可保留”“需修改”，再点“自己改”。编辑器只选中有问题的部分。采纳建议会保留原数据、引文编号和撤销记录。改过的句子必须重新核对。
3. **同一模型，换一台机器。** [DeePMD-kit v2](https://citework-paper-review.cherishedshortbread256.chatgpt.site/?paper=materials)的表 III 里，在 HEA、FP64、未压缩条件下，比较 se_atten 与 se_e2_a 的单步训练耗时。A100 上为 11.7 与 30.5 毫秒，128 核 EPYC 上为 159 与 53.4 毫秒。点设备名，在 PDF 第 17 页核实对应的两格。训练耗时无法直接说明分子动力学模拟速度。

打开时展示三份**事先保存的模型核对记录**。点击“在线重新核对”会重新请求模型。改写后的结论没有预置答案。免费模型的在线结果可能变化。

## 换成自己的任务

点“新建核对”，粘贴公开的综述和文献段落，或导入文本 PDF。每次选一篇来源，填入对应的引文编号。手选原句、记录个人判断和导出均可独立完成。更换文献会保留旧稿并另开副本，避免沿用旧证据。

编辑时旧依据仍可查阅，旧判断立即失效。作者可以采用局部修改、自己写、保留原句，或把证据不足的判断留待下一次核实。导出菜单提供纯文本和包含原句、页码、未决项与修改记录的 Markdown 核对单。

## 哪一步值得验证

用两篇论文的 16 个断言对照初版与末轮，整体判定都命中 15 题。在有指定证据的 14 题里，找齐预先标明的证据从 8 题增至 13 题。末轮多用了一次在线请求。四轮的[完整结果、错误和复现方法](eval/README.md)均保留，包含表现更差的一轮。

最值得重看的错误是 **61 人究竟代表谁**。研究招募了 63 人，摘要描述 61 人，报告绩点的有 59 人。初版看到 61 就放行。末轮两次判断有分歧，展示三处证据并交回作者，严格评分仍算未命中。这个开发集用于回归检查，不能代表任意新论文的准确率。

另有[不改正文、只换来源的模拟对照](eval/transfer.md)。同一句整体两次都不成立，真正该保留的半句却互换了。

## 判断怎样产生

- [证据与模型](web/inference.mjs)会给文献原句连续编号。在线模型判断断言、选择编号并提出局部修改。网页从原文取回证据，拒绝越界编号、重复答案和不能唯一定位的替换范围。数字复查独立读取原文，不把上一轮的判断作为答案传入。两次分歧会退回复核。
- [作者编辑](web/app.mjs)把判断绑定到草稿和当前来源。可以限定单段重查，含多篇引文时其余来源保留待查。人工核对不会被批量检查覆盖。[导出记录](web/report.mjs)区分已修改、保留和未核对。
- [原页预览](web/reader.mjs)在浏览器渲染 PDF，匹配文本位置。找不到可靠位置时提示手动核查。DeePMD 表 III 的两行经过人工校录，仅该表提供成对单元格高亮。普通导入暂不承诺解析任意表格。
- [保存的示例](web/records.mjs)和[评测集](eval/)分开管理。评测文件不会发布到工作台，网页不会查询评测答案。

## 限制和隐私

浏览器通过 [Kilo 匿名接口](https://kilo.ai/docs/gateway/authentication)调用 [Auto Free](https://kilo.ai/docs/getting-started/using-kilo-for-free)。无需登录或密钥，存在网络、限流和模型切换风险。**在线核对只使用公开资料。** 所选文字、必要的前句、文献标题及原文文本会发给 Kilo 和上游模型供应商，可能被记录。请勿提交个人信息、未公开论文或保密内容。故障时可手选依据，工具不会伪造成功结果。

草稿和已抽取的文本保存在当前浏览器，可通过“使用与隐私”清除。原始 PDF 留在本机，刷新后可重新关联。每批最多 12 句，文本 PDF 限 80 页、20 MB，原文约 7 万字符。扫描件需先做文字识别。公式、分栏、图表与跨页文字须对照原件。

## 开发与复核

静态网页，无构建步骤。在仓库根目录启动开发服务器，打开 [本地预览](http://127.0.0.1:8080)。测试使用 Node.js 22 或更高版本，无需模型请求。

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory web
```

```sh
node --test
node eval/bench.mjs check
node eval/bench.mjs compare eval/baseline.json eval/current.json
```

## 论文与许可

- Phillips, A. J. K. 等（2017）. [Irregular sleep/wake patterns are associated with poorer academic performance and delayed circadian and sleep/wake timing](https://doi.org/10.1038/s41598-017-03171-4). *Scientific Reports*, 7, 3216. [PDF](web/papers/sleep.pdf)
- Zeng, J. 等（2023）. [DeePMD-kit v2: A software package for deep potential models](https://doi.org/10.1063/5.0155600). *The Journal of Chemical Physics*, 159, 054801. [PDF](web/papers/materials.pdf)

两篇论文按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用，另有标注的材料除外。保留原始 PDF。展示用文本按页整理、修复断行并加高亮，省略部分公式、图表和参考文献。表 III 仅转录指定行与列。解析使用 [PDF.js](web/import/pdfjs/LICENSE)，字体和字符映射的许可随文件保留。
