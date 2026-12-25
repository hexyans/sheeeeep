# sheeeeep 0.3.2 本地验收

验收对象是项目根目录的 [sheeeeep.user.js](../sheeeeep.user.js) 和 `dist/chrome/` 中的 Manifest V3 扩展。浏览器测试直接加载构建产物，使用 Playwright 临时浏览器环境，拦截页面请求并模拟脚本管理器、模型和课程接口。测试不登录真实账号，不消耗模型额度，也不提交真实作业。

## 检查范围

| 项目           | 验收条件                                                                                                                                           | 相关用例                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Chrome 扩展    | 在临时 Chromium 配置中加载扩展，用键盘保存模型配置，切换页面后验证本机模型请求、富文本编辑器、切题和嵌套框架暂存。                                 | [扩展](../test/browser/extension.spec.ts)                                                                          |
| 操作与布局     | 桌面面板宽 348px，日志及短题单按内容收缩。切换页签时标题栏稳定，主要按钮留在可见区域。支持拖动、键盘移动和复位。                                   | [交互](../test/browser/experience.spec.ts)、[面板](../test/browser/panel.spec.ts)                                  |
| 窄屏           | 覆盖 280×260、320×400、360×740、768×320、1440×900 等视窗。无横向溢出，长题干可滚动。手机定位后可展开并保留筛选，原题或外层框架隐藏时保持面板展开。 | [视窗](../test/browser/appearance.spec.ts)、[交互](../test/browser/experience.spec.ts)                             |
| 外观和可访问性 | 系统主题和手动设置可切换，不重启模型请求。日志、答题和设置在深浅两种主题下通过 axe-core 的 WCAG A、AA 规则扫描。                                   | [外观](../test/browser/appearance.spec.ts)                                                                         |
| 任务与数据     | 区分播放、待确认和待核对。暂停、换题、切章及面板移除时不使用迟到的响应。自动提交前检查填入率，保留手填内容。凭据和普通设置独立保存。               | [章节](../test/browser/chapter.spec.ts)、[答题](../test/browser/questions.spec.ts)、[配置](../test/config.test.ts) |
| 性能           | 150 道模拟题首次检查最多 5 次整页题目查询。30 次无关计时更新期间不新增整页查询。隐藏答题页的明细节点数为 0，打开时能查看和搜索全部题目。           | [运行性能](../test/browser/runtime.spec.ts)、[进度](../test/progress.test.ts)                                      |
| 可复现构建     | 检查脚本语法、包名、锁文件、更新记录与版本标签，按源码重新构建后逐字节比较安装文件。                                                               | [构建脚本](../scripts/build.mjs)                                                                                   |

可访问性扫描使用专门开放的测试 Shadow DOM。生产安装包使用封闭 Shadow DOM，另有独立的重复注入和封闭性用例。自动检查覆盖所列场景，真实站点改版、账户权限、浏览器扩展行为以及模型回答质量仍需在实际使用中核对。

## 复现

使用 Node.js 24，在全新检出的项目根目录执行以下命令。已有安装文件时，先运行检查可发现未同步的构建产物。

```sh
npm ci --ignore-scripts
npx playwright install chromium firefox
npm run check
npm run test:browser -- --browser=firefox
GITHUB_REF_TYPE=tag GITHUB_REF_NAME=v0.3.2 npm run check:dist
```

`npm run check` 包含格式检查、类型检查、26 个单元测试、构建一致性检查和 Chromium 的 79 个离屏用例。Firefox 运行其中 78 个油猴用例。单独验证 32 秒模型响应、查看大题量测量和生成模拟界面预览可运行以下命令。

```sh
TEST_SLOW_MODEL=1 npm run test:browser -- extension.spec.ts
npm run test:browser -- runtime.spec.ts -g '150-question'
PREVIEW_DIR=./test-results/previews npm run test:browser -- appearance.spec.ts
```

## 样例

以下为模拟配置的浅色面板和 320×400 视窗下的章节设置。[日志和答题示例](../README.md)使用四道模拟题，图中密钥为测试值。

<img src="./settings.png" width="360" alt="桌面浅色模型设置面板" /> <img src="./compact-settings.png" width="290" alt="320 像素窄屏下的章节设置面板" />
