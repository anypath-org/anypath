# AnyPath 标志

[应用图标](../../web/src/anypath.svg)以一条白色折线勾勒字母 A 和回转的小径，底色从薄荷绿过渡到天蓝。图标为独立的手写 SVG，采用 128 × 128 坐标系。

在 web 目录运行 `pnpm exec tauri icon ../docs/brand/icon.json -o src-tauri/brand` 导出平台图标，运行 `pnpm run build` 构建网页。

安卓图标由[前景](android-foreground.svg)和[背景](android-background.svg)两层组成，系统只显示画布中间约三分之二，图形须留足边距。[icon.json](icon.json) 中的 `android_fg_scale` 只影响安卓 8 以下的旧式图标。

旧方案保存在 [山景](landscape.svg)、[风景插画](meadow.svg)、 [双路径](links.svg)、[折峰](peak.svg) 和 [交织](weave.svg)。
