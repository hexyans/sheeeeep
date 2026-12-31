# sheeeeep 本地验收

验收对象是项目根目录的 [sheeeeep.user.js](../sheeeeep.user.js) 和 `dist/chrome/` 中的 Manifest V3 扩展。浏览器测试直接加载构建产物，使用 Playwright 临时浏览器环境，拦截页面请求并模拟脚本管理器、模型和课程接口。测试不登录真实账号，不消耗模型额度，也不提交真实作业。

## 检查范围

| 项目           | 验收条件                                                                                                                                                         | 相关用例                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome 扩展    | 在临时 Chromium 配置中加载扩展，用键盘保存模型配置，切换页面后验证图片传输、本机模型请求、富文本编辑器、切题和嵌套框架暂存。暂停和离页会关闭未完成的 HTTP 连接。 | [扩展](../test/browser/extension.spec.ts)、[图片](../test/images.test.ts)                                                                                     |
| 操作与布局     | 桌面日志、答题和设置页均为 288×536px，日志从上往下填充，溢出后在列表内滚动。切换页签时标题栏稳定，主要按钮留在可见区域。支持拖动、键盘移动和复位。               | [交互](../test/browser/experience.spec.ts)、[面板](../test/browser/panel.spec.ts)                                                                             |
| 窄屏           | 覆盖 280×260、320×400、360×740、768×320、1440×900 等视窗。无横向溢出，长题干可滚动。手机定位后可展开并保留筛选，原题或外层框架隐藏时保持面板展开。               | [视窗](../test/browser/appearance.spec.ts)、[交互](../test/browser/experience.spec.ts)                                                                        |
| 外观和可访问性 | 系统主题和手动设置可切换，不重启模型请求。日志、答题和设置在深浅两种主题下通过 axe-core 的 WCAG A、AA 规则扫描。                                                 | [外观](../test/browser/appearance.spec.ts)                                                                                                                    |
| 任务与数据     | 区分播放、待确认和待核对。暂停、换题、切章及面板移除时不使用迟到的响应。任务框消失时停止切章。自动提交前检查填入率，保留手填内容。凭据和普通设置独立保存。       | [章节](../test/browser/chapter.spec.ts)、[切题](../test/browser/platforms.spec.ts)、[答题](../test/browser/questions.spec.ts)、[配置](../test/config.test.ts) |
| 性能           | 150 道模拟题首次检查最多 5 次整页题目查询。30 次无关计时更新期间不新增整页查询。隐藏答题页的明细节点数为 0，打开时能查看和搜索全部题目。                         | [运行性能](../test/browser/runtime.spec.ts)、[进度](../test/progress.test.ts)                                                                                 |
| 可复现构建     | 检查脚本语法、包名、锁文件、更新记录与版本标签，按源码重新构建后逐字节比较安装文件。                                                                             | [构建脚本](../scripts/build.mjs)                                                                                                                              |

可访问性扫描使用专门开放的测试 Shadow DOM。生产安装包使用封闭 Shadow DOM，另有独立的重复注入和封闭性用例。自动检查覆盖所列场景，真实站点改版、账户权限、浏览器扩展行为以及模型回答质量仍需在实际使用中核对。

## 提交保护

- [提交判断](../test/submit.test.ts)、[章节测试](../test/browser/chapter.spec.ts)和[平台测试](../test/browser/platforms.spec.ts)覆盖 0%、50% 和默认门槛。章节作业和独立作业共用同一填入率门槛与提交保护。题图下载失败、模型请求失败、被限流、回复缺少消息或答案结构损坏时，本轮当前及后续作业均不自动提交。重新检查后可恢复。主动关闭图片发送时保留原有门槛。模型返回合法空数组或无法唯一匹配时，仍按配置门槛判断，零填入始终禁止提交。
- 手填冲突、填入后读回失败或提交前复核发现变化时，该作业停止提交。提交前仍有已确认答案时尝试暂存，进入确认步骤后不再暂存或自动确认。已发送的操作无法撤回。

## 性能和资源释放

- [进度基准](../test/performance.test.ts)分别创建 150、500、1000 题，每题更新两次状态，每次都读取统计。预热 3 轮，报告随后 11 轮的中位耗时。此数值只覆盖本地进度更新和统计，受机器负载影响，不用作通过条件。[进度测试](../test/progress.test.ts)逐步与全量重算对照，并验证万题列表改单题时只替换一组。
- [浏览器基准](../test/browser/performance.spec.ts)在同样三档题量下使用模拟时钟。智慧树完成初始识别后，30 次无关计时更新不新增整页查询或题目解析。仅改变一个选项的样式类时只重读该题。仍会探测可见性、Vue、影子节点和图片源变化，相关行为由[换题测试](../test/browser/wisdom.spec.ts)覆盖。
- 反复暂停、继续和切页 20 轮，核对 40 次请求取消、迟到响应和定时器、观察器数量。再推进 1 小时模拟时间，卸载后检查循环定时器和观察器归零，并请求垃圾回收，用弱引用检查 20 个旧题目和 20 个旧面板。[异步测试](../test/async.test.ts)和[图片测试](../test/images.test.ts)另查嵌套任务、端口、监听器和图片读取的清理。

## 复现

使用 Node.js 24，在全新检出的项目根目录执行以下命令。已有安装文件时，先运行检查可发现未同步的构建产物。

```sh
npm ci --ignore-scripts
npx playwright install chromium firefox
npm run check
npm run test:browser -- --browser=firefox
GITHUB_REF_TYPE=tag GITHUB_REF_NAME="v$(node -p "require('./package.json').version")" npm run check:dist
```

`npm run check` 包含格式检查、类型检查、单元测试、构建一致性检查和 Chromium 离屏测试。Firefox 运行相同的油猴用例，跳过 Chrome 扩展测试。设置 `TEST_LONG_RUN=1` 可把资源释放测试延长到 200 轮切页、400 次取消和 24 小时模拟时间。以下命令可单独运行慢响应检查、性能基准和界面预览。

```sh
TEST_SLOW_MODEL=1 npm run test:browser -- extension.spec.ts
npm run benchmark
TEST_LONG_RUN=1 npm run benchmark
TEST_LONG_RUN=1 npm run test:browser -- performance.spec.ts --browser=firefox
npm run test:browser -- runtime.spec.ts -g '150-question'
PREVIEW_DIR=./test-results/previews npm run test:browser -- appearance.spec.ts
```

## 样例

以下为模拟配置的浅色面板和 320×400 视窗下的章节设置。[日志和答题示例](../README.md)使用四道模拟题，图中密钥为测试值。

<img src="./settings.png" width="360" alt="桌面浅色模型设置面板" /> <img src="./compact-settings.png" width="290" alt="320 像素窄屏下的章节设置面板" />
