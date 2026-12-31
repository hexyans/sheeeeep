# 插件面板设计系统

面板挂在封闭的 Shadow DOM 中。插件的全局变量只定义在 [tokens.css](./tokens.css) 的 `.panel` 上，浅色为默认值，`data-theme="dark"` 覆盖颜色和阴影。油猴和 Chrome 扩展通过 [style.css](./style.css) 构建同一份样式。修改后运行 `npm run build`。

## 改哪里

| 需求                                             | 入口                                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 调整字号、颜色、间距、轮廓、圆角、动效和面板尺寸 | [tokens.css](./tokens.css)                                                                                                                |
| 修改控件结构、交互、无障碍标签或默认样式         | [components.tsx](./components.tsx) 和 [components.css](./components.css)                                                                  |
| 增加图标                                         | [icons.tsx](./icons.tsx) 的 `paths`，使用 24 × 24 画布，颜色跟随文字                                                                      |
| 调整标题栏、主导航和底栏                         | [panel.css](./panel.css)                                                                                                                  |
| 调整页面编排                                     | [activity.css](./activity.css)、[answers.css](./answers.css)、[settings.css](./settings.css)，小窗口覆写放在 [compact.css](./compact.css) |

项目标识使用 `BrandMark`。它与官网、油猴安装信息共用[小羊原图](../../site/sheep.svg)，构建时直接嵌入面板。Chrome 扩展清单沿用[同款 PNG](../extension/icon.png)。

控件统一从 `./components.tsx` 导入。视图负责传入数据、文案和事件。按钮默认 `type="button"`，保存表单才显式指定 `type="submit"`。纯图标操作使用带 `label` 的 `IconButton`。输入项使用 `Field` 绑定标签和输入框，附属操作通过 `action` 放进框内。

```tsx
<>
  <Button variant="primary" icon="reload" onClick={retry} disabled={!enabled}>
    重新检查
  </Button>
  <IconButton icon="trash" label="清空日志" onClick={clear} />
</>
```

## 排版与间距

参考 [Cuvii 的字体排版笔记](https://cuvii.dev/notes/zh/typography/)，让文字层级和相对距离共同表达内容归属。品牌、任务、分组、正文、辅助文字和时间分别使用 `--type-brand`、`--type-title`、`--type-heading`、`--type-body`、`--type-caption` 和 `--type-index`。中英混排使用系统字体与自动间距，时间和题号使用等宽字。长题目允许换行，显示排版不改写原文。

间距从 `--space-1` 到 `--space-6`，每档增加 4px。说明文字靠近所属控件，使用 `--gap-label`。相邻表单项使用 `--gap-row`，分组之间用 `--gap-section`。定位逻辑会读停靠边距和键盘步长，相关变量需解析为像素值。

日志、答题与设置页默认均为宽 288px、高 536px，低矮窗口按可用高度收缩。课程概览上下各留 16px，标题和说明之间留 4px。日志标题下和相邻条目之间各留 8px，时间与正文首行对齐。日志从上往下填充，剩余空间留在最后一条和底栏之间。填满后只滚动日志列表，手动上翻时暂停跟随。

课程首页首次运行时，[run.ts](../core/run.ts) 记录当前页面、音视频播放偏好、章节切换方式、自动答题状态和下一步操作。默认尺寸下这五条记录各占一行。重新检查只追加一条记录，保存偏好时只补充有变化的项目。

顶部页签整组高 32px，选中块高 24px。描边和阴影属于整组，选中项只改变底色、文字颜色和字重。颜色由 `--tab-*` 和 `--shadow-tabs` 控制。

相邻轮廓遵守 **内圆角 = 外圆角 − 实际内缩**。默认面板的四边各留 12px，导航四边各留 4px，对应 24 → 12 → 8px 的圆角。调整 `--panel-inset` 或 `--control-inset` 时，外层半径会从内层自动反推。描边用内阴影，不占布局尺寸。浏览器支持时通过 [corner-shape](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/corner-shape) 绘制连续圆角，其他浏览器保留同一组半径。圆点、开关和进度条保留圆形或胶囊形。

## 验证

在仓库根目录运行以下命令。预览使用模拟数据，输出到本地测试目录。

```sh
npm run build
node --test test/design.test.ts
PREVIEW_DIR=./test-results/previews npm run test:browser -- design.spec.ts appearance.spec.ts --output=test-results/chromium
npm run test:browser -- --browser=firefox design.spec.ts appearance.spec.ts --output=test-results/firefox
```
