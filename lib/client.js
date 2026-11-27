// 十六公众号助手 · 浏览器半边
//
// 这个文件只做三件事：把用户贴进来的东西收好 → 交给 Host 排版 → 存进公众号草稿箱。
// 版式学习、HTML 清洗、浏览器自动化全在 lib/index.js（Host 半边）；这里不碰公众号后台，
// 也不引任何 npm 依赖：React 由宿主提供，没有 JSX，没有构建步骤。
//
// 视觉上它是一张摊开的稿纸：不规则圆角、描边代替投影、胶带、虚线、贴纸和一枚「十六」印章，
// 全部是纯 CSS（见下面 CSS 常量）。明暗、语言都跟着宿主走，也能在面板里手动覆盖。

window.__ModuleLoader__.load({
	id: 'dsh-shiliu-wechat-assistant',
	factory: (require) => {
		const module = { exports: {} }
		const exports = module.exports
		Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

		const React = require('react')
		const h = React.createElement
		const { useState, useEffect, useRef, useCallback, useMemo } = React

		// Host 半边的接口前缀，见 docs/API.md
		const BASE = '/shiliu'
		const API = '/shiliu/api'
		const PANEL = 'dsh-shiliu-wechat-assistant'
		const ICON = '/shiliu/icon.svg'
		const MP_HOME = 'https://mp.weixin.qq.com/'

		// 侧栏入口排序：旧插件 7，跟做图 9，这里卡在中间
		const SIDEBAR_ORDER = 8

		// 由 apply() 提前接上的宿主上下文；服务不可用时一律静默退化
		let pluginCtx = null

		// ════════════════════════════════════════════════════════════════════
		// 文案：中文一份、英文一份，全部走 t('key')，不依赖外部文件
		// ════════════════════════════════════════════════════════════════════
		const TEXT = {
			zh: {
				// —— 外壳 ——
				'app.title': '十六公众号助手',
				'rail.group': '工作台',
				'rail.view': '视图',
				'rail.preview': '预览',
				'rail.on': '开',
				'rail.off': '关',
				'rail.loggedIn': '已登录',
				'rail.loggedOut': '还没登录',
				'rail.version': 'v1.0.1',
				'facts.theme': '当前版式',
				'facts.versions': '存的版式',
				'facts.history': '存过的草稿',
				'facts.chars': '字数',
				'facts.byline': '署名',
				'facts.none': '还没存',
				'facts.unset': '还没设',
				'head.composeEyebrow': '第一步',
				'head.composeTitle': '把内容放进来',
				'head.composeDesc': '粘贴、拖进来、从别处复制都行。右边马上能看见排好的样子，不满意就换一版。',
				'head.templatesEyebrow': '版式',
				'head.templatesTitle': '我的版式',
				'head.templatesDesc': '看到喜欢的文章，把链接放进来，它就学成一种版式，下次一键套用。',
				'head.accountEyebrow': '账号',
				'head.accountTitle': '存草稿的习惯',
				'head.accountDesc': '署名、作者名、合集这些只在存草稿时用，改一次就记住。',
				'head.historyEyebrow': '历史',
				'head.historyTitle': '存过的草稿',
				'head.historyDesc': '点开能回看，也能拿回去接着改。',
				'app.tag': '粘贴一段内容，剩下的交给我',
				'app.seal': '十六',

				// —— 页签 ——
				'tab.compose': '排版',
				'tab.templates': '版式',
				'tab.account': '账号',
				'tab.history': '历史',
				'tab.aria': '面板页签',

				// —— 顶栏 ——
				'top.themeSystem': '跟随系统',
				'top.themeLight': '浅色',
				'top.themeDark': '深色',
				'top.langToEn': 'EN',
				'top.langToZh': '中',
				'top.langTipEn': '切换成 English',
				'top.langTipZh': '切回中文',
				'top.loginOn': '已登录',
				'top.loginOff': '还没登录',
				'top.loginUnknown': '还没查过',
				'top.loginTip': '公众号登录状态，点一下去「账号」里看',

				// —— 打开 ——
				'load.booting': '正在打开稿纸…',
				'load.failTitle': '面板没能打开',

				// —— 欢迎卡 ——
				'onboard.title': '先认识一下',
				'onboard.sticker': '第一次用',
				'onboard.body': '把要发的文字贴进来，需要的话给几张图；我照着你的审美排好版，直接存进公众号草稿箱——最后一步发布还是你自己在后台点。先告诉我落款怎么写。',
				'onboard.byline': '落款',
				'onboard.bylinePh': '文：十六',
				'onboard.author': '作者名',
				'onboard.authorPh': '十六',
				'onboard.hint': '这两项之后能在「账号」里改。',
				'onboard.save': '就这么写',
				'onboard.saving': '正在保存…',
				'onboard.later': '回头再说',
				'onboard.saved': '记下了',

				// —— 排版页 ——
				'compose.title': '把要发的东西放这儿',
				'compose.sub': '文字、图片、从别处复制来的排版都收，我会重新排一遍。',
				'compose.ph': '把要发的文字贴进来吧。图片可以直接拖进来，或者从别处复制粘贴。',
				'compose.count': '去掉空白 {n} 字',
				'compose.addImage': '加图片',
				'compose.notImage': '这个文件不是图片，换成 png / jpg 试试',
				'compose.altImage': '图片',
				'compose.clear': '清空',
				'compose.dropHere': '松手，图片就收进来',
				'compose.pasteHint': '从网页复制的内容会自动去掉杂七杂八的样式，只留文字和图片。',
				'compose.uploading': '正在收图片…',
				'compose.uploadingMany': '正在收 {n} 张图片…',
				'compose.uploadDone': '图片放好了，插在光标那儿',
				'compose.uploadDoneMany': '{n} 张图片都放好了，插在光标那儿',
				'compose.uploadSome': '有 {n} 张没收下，可能是格式或者大小不对',
				'compose.emptyWarn': '先贴点东西进来，我再排',

				'compose.refHint': '想照着以前的文章排？可以给个链接',
				'compose.refLabel': '那篇文章的链接',
				'compose.refPh': 'https://mp.weixin.qq.com/s/…',
				'compose.refTip': '我会去看它的版式，然后照着排——不填就让它自己设计。',
				'compose.tplLabel': '或者用之前存过的版式',
				'compose.tplNone': '不用，让它自由设计',
				'compose.tplTip': '存过的版式排得更快，也更像之前那篇。',

				// —— 版式选择 ——
				'layout.chooseTitle': '想要什么感觉',
				'layout.sub': '四套现成的，点一个就行；随时能换。',
				'layout.lockedSub': '这次照你给的文章排，这四个先放着。',
				'layout.lockedSticker': '照这篇排',
				'layout.lockedBadge': '这次不用',
				'layout.go': '生成排版',
				'layout.busy': '正在排…',
				'layout.goHint': '排好之后可以先看，再决定存不存。',
				'layout.failTitle': '这次没排出来',
				'layout.resetRef': '改回自动设计',
				'layout.modeTemplate': '用存过的版式',
				'layout.modeReference': '照这篇排',

				// —— 预览 ——
				'preview.title': '排好了，看看',
				'preview.size': '预览宽度',
				'preview.phone': '手机',
				'preview.wide': '宽屏',
				'preview.copy': '复制排版 HTML',
				'preview.copyHint': '给要自己改样式的人：把这段 HTML 复制走',
				'preview.copyOk': 'HTML 复制好了',
				'preview.copyFail': '复制没成功，可能是浏览器拦了；可以全选预览区手动复制',
				'preview.headline': '标题',
				'preview.headlinePh': '留空就用正文第一句',
				'preview.summary': '摘要',
				'preview.summaryPh': '一百字以内，放在标题下面（也可以不写）',
				'preview.warnings': '有几处我拿不准',
				'preview.reading': '大约读 {n} 分钟',
				'preview.fallbackChip': '参考没读成，改成自动设计',
				'preview.remake': '重新排',
				'preview.needLayout': '先生成排版，再存草稿',
				'preview.hide': '收起',
				'preview.hideHint': '收起预览，把地方留给粘贴框',
				'preview.emptyTitle': '排好的样子会出现在这里',
				'preview.emptyBody': '三步：贴内容 → 生成排版 → 存进草稿箱。发布还是你自己去后台点。',
				'preview.emptyStep1': '① 贴内容',
				'preview.emptyStep2': '② 生成排版',
				'preview.emptyStep3': '③ 存进草稿箱',

				// —— 存草稿 ——
				'save.go': '存进草稿箱',
				'save.busy': '正在存…',
				'save.busyHint': '这一步会打开浏览器操作公众号后台，可能要一两分钟，别关这个页面。',
				'save.footHint': '存进去是草稿，不会直接发出去。',
				'save.progressTitle': '正在存进草稿箱',
				'save.preparing': '正在打开浏览器…',
				'save.okTitle': '已经存进草稿箱了',
				'save.okHint': '去公众号后台「草稿箱」里看一眼，顺手点发布。',
				'save.untitled': '（还没起标题）',
				'save.savedAs': '作者 {name}',
				'save.savedAlbum': '合集 {album}',
				'save.goPublish': '去公众号后台点发布',
				'save.again': '再存一次',
				'save.loginTitle': '需要扫码登录',
				'save.loginBody': '公众号后台需要你扫码。点下面按钮会弹出一个浏览器窗口，扫完它自己接着存，不用回来操作。',
				'save.loginOpen': '打开登录窗口',
				'save.failTitle': '这次没存进去',
				'save.otherRunning': '上一篇还在存',
				'save.otherRunningDesc': '等它跑完再存这篇，不然会抢浏览器。一般一两分钟。',

				// —— 版式页 ——
				'templates.addTitle': '给一篇你觉得好看的文章',
				'templates.addSub': '我去学它的版式，文字、标题、图片、装饰都学，以后一键套用。',
				'templates.urlLabel': '文章链接',
				'templates.urlPh': 'https://mp.weixin.qq.com/s/…',
				'templates.urlHint': '公众号里那篇文章的链接，复制过来就行。',
				'templates.nameLabel': '给它起个名字',
				'templates.namePh': '例如：杂志感长文',
				'templates.nameHint': '不填的话，我就用文章标题。',
				'templates.addHint': '读版式要十几秒，读的是字体、字号、段落、标题、图片和装饰，不会抄原文。',
				'templates.addGo': '学这个版式',
				'templates.adding': '正在读那篇…',
				'templates.added': '学会了：{name}',
				'templates.addFail': '这篇没读成',
				'templates.listTitle': '存过的版式',
				'templates.listSub': '一共 {n} 个',
				'templates.kindCard': '卡片版式',
				'templates.kindStyle': '长文版式',
				'templates.cardsN': '{n} 张卡片',
				'templates.blocksN': '{n} 段',
				'templates.sourceLink': '看看原文章',
				'templates.use': '用这个排',
				'templates.del': '删掉',
				'templates.delAsk': '把「{name}」删掉？删了就找不回来了。',
				'templates.delYes': '删掉',
				'templates.deleted': '删掉了',
				'templates.using': '就用这个版式',
				'templates.usingNamed': '就用「{name}」排',
				'templates.emptyTitle': '还没有参考版式',
				'templates.emptyBody': '给一篇你觉得排得好看的文章，我就能照着学。',
				'templates.emptyCta': '给个链接',
				'templates.untitled': '还没起名字',
				'templates.needUrl': '先把文章链接贴上',

				// —— 账号页 ——
				'account.loginTitle': '公众号登录',
				'account.loginSub': '存草稿要用到，登录一次能管一阵子。',
				'account.loggedIn': '已经登录，能直接存草稿',
				'account.loggedOut': '还没登录，第一次存草稿时会让你扫码',
				'account.loginOkHint': '登录状态存在本机，过期了我会提醒你。',
				'account.loginHint': '点下面按钮会弹出一个浏览器窗口，用公众号管理员的微信扫码就行。',
				'account.loginGo': '打开登录窗口',
				'account.loginCheck': '再检查一次',
				'account.loggingIn': '正在打开浏览器检查…',
				'account.loginPopup': '会弹出浏览器，别把弹窗拦了。',
				'account.loginOk': '登录着，可以存',
				'account.loginStill': '还是没登上，再试一次或者去公众号后台确认一下',
				'account.lastAt': '上次检查：{when}',

				'account.prefsTitle': '存草稿时默认带上',
				'account.prefsSub': '改一次就记住，以后不用每次都填。',
				'account.byline': '落款',
				'account.bylinePh': '文：十六',
				'account.bylineHint': '放在正文末尾那一行，空着就不落款。',
				'account.author': '作者',
				'account.authorPh': '十六',
				'account.authorHint': '公众号后台「作者」那一栏，最多 8 个字。',
				'account.album': '默认合集',
				'account.albumNone': '不归合集',
				'account.albumPh': '例如：日常随笔',
				'account.albumHint': '留空就不归到合集里。',
				'account.albumsLoad': '从公众号读合集',
				'account.albumsLoading': '正在读合集…',
				'account.albumsEmpty': '没读到合集，可能这个号还没建过。',
				'account.original': '默认声明原创',
				'account.originalHint': '存草稿时勾上「原创」，发布前还能改。',
				'account.defaultTheme': '默认版式',
				'account.defaultThemeHint': '排版页一打开就选它。',
				'account.coverMode': '封面',
				'account.coverAuto': '用正文第一张图',
				'account.coverNone': '不设封面',
				'account.coverHint': '想换封面，存完在公众号后台换更顺手。',
				'account.save': '保存这些设置',
				'account.saving': '正在保存…',
				'account.saved': '存好了，下次就用这套',
				'account.unsaved': '有改动还没存',
				'account.saveHint': '不点保存也不算数。',

				'account.viewTitle': '显示与语言',
				'account.viewSub': '跟左下角那两个小开关是一回事。',
				'account.themeMode': '明暗',
				'account.themeSystem': '跟随系统',
				'account.themeLight': '浅色',
				'account.themeDark': '深色',
				'account.themeHint': '「跟随系统」会跟 DSH 自己的明暗走。',
				'account.lang': '语言',
				'account.langZh': '中文',
				'account.langEn': 'English',
				'account.langHint': '切完马上生效，不用刷新。',

				// —— 历史页 ——
				'history.title': '存过的草稿',
				'history.sub': '一共 {n} 条',
				'history.refresh': '刷新',
				'history.loading': '正在翻记录…',
				'history.failTitle': '记录没读出来',
				'history.saved': '已存',
				'history.failed': '没成',
				'history.untitled': '（没标题）',
				'history.open': '看看',
				'history.close': '收起',
				'history.reuse': '接着改',
				'history.del': '删掉',
				'history.delAsk': '这条记录删掉？只删记录，公众号后台的草稿还在。',
				'history.deleted': '记录删掉了',
				'history.emptyTitle': '还没有存过草稿',
				'history.emptyBody': '去排版页贴一段内容，排一下，再存进草稿箱，这里就有记录了。',
				'history.emptyCta': '去排一篇',
				'history.opening': '正在打开…',
				'history.noDetail': '这条没有留下正文',
				'history.appmsgid': '草稿号 {id}',
				'history.byTemplate': '用的是「{name}」',
				'history.reseeded': '内容搬回来了，接着改吧',

				// —— 错误 ——
				'err.network': '连不上插件服务',
				'err.networkHint': '看看 DSH 还在不在运行，然后点「再试一次」。',
				'err.login': '公众号那边需要重新登录',
				'err.loginHint': '点「打开登录窗口」，扫码之后会自动接着做刚才那一步。',
				'err.busy': '上一篇还在存',
				'err.busyHint': '等它跑完（一般一两分钟）再存这篇。',
				'err.extract': '那篇文章的版式没读出来',
				'err.extractHint': '可能是链接不是图文，或者文章要登录才能看。换一篇，或者让它自动设计。',
				'err.tooLarge': '图片太大了',
				'err.tooLargeHint': '单张别超过 8MB，压小一点再试。',
				'err.server': '服务那边出错了',
				'err.serverHint': '再试一次；一直这样就把这条消息发给维护的人。',
				'err.generic': '这一步没成',
				'err.genericHint': '再试一次；还不行的话，把下面这行原文发给维护的人。',

				// —— 零碎 ——
				'common.retry': '再试一次',
				'common.cancel': '算了',
				'common.dismiss': '知道了',
				'common.later': '等会儿再说',

				// —— 时间 ——
				'time.justNow': '刚刚',
				'time.minAgo': '{n} 分钟前',
				'time.hourAgo': '{n} 小时前',
				'time.dayAgo': '{n} 天前',
			},

			en: {
				// —— shell ——
				'app.title': 'Shiliu Studio',
				'rail.group': 'Workspace',
				'rail.view': 'View',
				'rail.preview': 'Preview',
				'rail.on': 'on',
				'rail.off': 'off',
				'rail.loggedIn': 'Signed in',
				'rail.loggedOut': 'Not signed in',
				'rail.version': 'v1.0.1',
				'facts.theme': 'Style',
				'facts.versions': 'Saved styles',
				'facts.history': 'Saved drafts',
				'facts.chars': 'Characters',
				'facts.byline': 'Byline',
				'facts.none': 'none yet',
				'facts.unset': 'not set',
				'head.composeEyebrow': 'Step one',
				'head.composeTitle': 'Paste your content',
				'head.composeDesc': 'Paste it, drop it, or copy it in from anywhere. The layout shows up on the right — swap it if you do not like it.',
				'head.templatesEyebrow': 'Layouts',
				'head.templatesTitle': 'My layouts',
				'head.templatesDesc': 'Drop in the link of an article you like, and it learns the look. One click next time.',
				'head.accountEyebrow': 'Account',
				'head.accountTitle': 'How drafts get saved',
				'head.accountDesc': 'Byline, author and album only matter when saving. Set them once and forget.',
				'head.historyEyebrow': 'History',
				'head.historyTitle': 'Saved drafts',
				'head.historyDesc': 'Open one to look, or take it back to edit.',
				'app.tag': "Paste your text. I'll do the layout.",
				'app.seal': '16',

				// —— tabs ——
				'tab.compose': 'Compose',
				'tab.templates': 'Layouts',
				'tab.account': 'Account',
				'tab.history': 'History',
				'tab.aria': 'Panel tabs',

				// —— top bar ——
				'top.themeSystem': 'System',
				'top.themeLight': 'Light',
				'top.themeDark': 'Dark',
				'top.langToEn': 'EN',
				'top.langToZh': '中',
				'top.langTipEn': 'Switch to English',
				'top.langTipZh': 'Back to Chinese',
				'top.loginOn': 'Signed in',
				'top.loginOff': 'Not signed in',
				'top.loginUnknown': 'Not checked yet',
				'top.loginTip': 'WeChat sign-in status — click to open Account',

				// —— boot ——
				'load.booting': 'Opening the drafting table…',
				'load.failTitle': "The panel didn't open",

				// —— welcome card ——
				'onboard.title': 'A quick hello',
				'onboard.sticker': 'First time',
				'onboard.body': "Paste what you want to publish — text, a few photos, whatever. I'll set it to a layout that suits your taste and save it straight into your WeChat draft box; you still press publish yourself. First, how should the byline read?",
				'onboard.byline': 'Byline',
				'onboard.bylinePh': 'By: Shiliu',
				'onboard.author': 'Author name',
				'onboard.authorPh': 'Shiliu',
				'onboard.hint': 'You can change both later under Account.',
				'onboard.save': 'Save that',
				'onboard.saving': 'Saving…',
				'onboard.later': 'Maybe later',
				'onboard.saved': 'Noted',

				// —— compose ——
				'compose.title': 'Put your piece here',
				'compose.sub': 'Text, images, or a copy-pasted layout — I re-typeset all of it.',
				'compose.ph': 'Paste your text here. Drop images in, or copy and paste them from anywhere.',
				'compose.count': '{n} characters, spaces excluded',
				'compose.addImage': 'Add images',
				'compose.notImage': "That file isn't an image — try a png or jpg",
				'compose.altImage': 'Image',
				'compose.clear': 'Clear',
				'compose.dropHere': 'Drop it — images land here',
				'compose.pasteHint': 'Pasted web content gets stripped down to text and images.',
				'compose.uploading': 'Collecting the image…',
				'compose.uploadingMany': 'Collecting {n} images…',
				'compose.uploadDone': 'Image added at the cursor',
				'compose.uploadDoneMany': '{n} images added at the cursor',
				'compose.uploadSome': "{n} didn't make it — wrong format or too large",
				'compose.emptyWarn': 'Paste something first and I can lay it out',

				'compose.refHint': 'Want it to match an older article? Give me a link',
				'compose.refLabel': 'Link to that article',
				'compose.refPh': 'https://mp.weixin.qq.com/s/…',
				'compose.refTip': "I'll study its layout and follow it — leave it empty and I'll design one.",
				'compose.tplLabel': 'Or use a saved layout',
				'compose.tplNone': 'No — let me design it',
				'compose.tplTip': 'Saved layouts are faster and look like that article.',

				// —— layout choice ——
				'layout.chooseTitle': 'What should it feel like',
				'layout.sub': 'Four ready-made ones. Pick any — you can change it later.',
				'layout.lockedSub': "This time I'm following the article you gave me.",
				'layout.lockedSticker': 'Following that article',
				'layout.lockedBadge': 'Not this time',
				'layout.go': 'Lay it out',
				'layout.busy': 'Setting the type…',
				'layout.goHint': 'You get to look at it before anything is saved.',
				'layout.failTitle': "That didn't come out",
				'layout.resetRef': 'Back to auto design',
				'layout.modeTemplate': 'Using a saved layout',
				'layout.modeReference': 'Following that article',

				// —— preview ——
				'preview.title': 'Here it is',
				'preview.size': 'Preview width',
				'preview.phone': 'Phone',
				'preview.wide': 'Wide',
				'preview.copy': 'Copy layout HTML',
				'preview.copyHint': 'For people who style it themselves — copies the HTML',
				'preview.copyOk': 'HTML copied',
				'preview.copyFail': 'Copy was blocked by the browser — select the preview and copy manually',
				'preview.headline': 'Title',
				'preview.headlinePh': "Empty means I'll use the first line",
				'preview.summary': 'Summary',
				'preview.summaryPh': 'A line or two under the title (optional)',
				'preview.warnings': 'A few things I was unsure about',
				'preview.reading': 'about {n} min read',
				'preview.fallbackChip': "Couldn't read the reference — designed it myself",
				'preview.remake': 'Lay it out again',
				'preview.needLayout': 'Lay it out first, then save the draft',
				'preview.emptyTitle': 'The typeset page shows up here',
				'preview.emptyBody': 'Three steps: paste → lay it out → save to drafts. Publishing stays in your hands.',
				'preview.emptyStep1': '① Paste',
				'preview.emptyStep2': '② Lay it out',
				'preview.emptyStep3': '③ Save the draft',

				// —— saving ——
				'save.go': 'Save to drafts',
				'save.busy': 'Saving…',
				'save.busyHint': "This drives a real browser through the WeChat backend — it can take a minute or two. Keep this page open.",
				'save.footHint': 'It lands as a draft. Nothing gets published.',
				'save.progressTitle': 'Saving to your draft box',
				'save.preparing': 'Opening the browser…',
				'save.okTitle': 'It is in your draft box',
				'save.okHint': 'Open the draft box in WeChat and press publish whenever you are ready.',
				'save.untitled': '(no title yet)',
				'save.savedAs': 'author {name}',
				'save.savedAlbum': 'album {album}',
				'save.goPublish': 'Open WeChat to publish',
				'save.again': 'Save again',
				'save.loginTitle': 'We need a scan to sign in',
				'save.loginBody': 'The WeChat backend wants your QR scan. The button below opens a browser window — scan it and the save carries on by itself.',
				'save.loginOpen': 'Open the sign-in window',
				'save.failTitle': "It didn't save",
				'save.otherRunning': 'Another draft is still saving',
				'save.otherRunningDesc': "Let it finish first or the two will fight over the browser. Usually a minute or two.",

				// —— layouts tab ——
				'templates.addTitle': 'Hand me an article you like the look of',
				'templates.addSub': 'I learn its type, headings, images and ornaments, ready to reuse in one click.',
				'templates.urlLabel': 'Article link',
				'templates.urlPh': 'https://mp.weixin.qq.com/s/…',
				'templates.urlHint': 'Just copy the link to that article.',
				'templates.nameLabel': 'Give it a name',
				'templates.namePh': 'e.g. magazine-style long read',
				'templates.nameHint': "Leave it empty and I'll use the article title.",
				'templates.addHint': 'Reading a layout takes a few seconds — type, sizes, paragraphs, headings, images and ornaments. No text is copied.',
				'templates.addGo': 'Learn this layout',
				'templates.adding': 'Reading that article…',
				'templates.added': 'Learned it: {name}',
				'templates.addFail': "Couldn't read that one",
				'templates.listTitle': 'Saved layouts',
				'templates.listSub': '{n} in total',
				'templates.kindCard': 'Card layout',
				'templates.kindStyle': 'Long-form layout',
				'templates.cardsN': '{n} cards',
				'templates.blocksN': '{n} blocks',
				'templates.sourceLink': 'See the original',
				'templates.use': 'Use this',
				'templates.del': 'Delete',
				'templates.delAsk': 'Delete "{name}"? It cannot be undone.',
				'templates.delYes': 'Delete it',
				'templates.deleted': 'Deleted',
				'templates.using': 'Using this layout',
				'templates.usingNamed': 'Using "{name}"',
				'templates.emptyTitle': 'No reference layouts yet',
				'templates.emptyBody': 'Send me an article you think is well designed and I will learn from it.',
				'templates.emptyCta': 'Give me a link',
				'templates.untitled': 'Untitled',
				'templates.needUrl': 'Paste the article link first',

				// —— account tab ——
				'account.loginTitle': 'WeChat sign-in',
				'account.loginSub': 'Saving drafts needs it, and one sign-in lasts a while.',
				'account.loggedIn': 'Signed in — saving works right away',
				'account.loggedOut': 'Not signed in — the first save will ask you to scan',
				'account.loginOkHint': 'The session lives on this machine; I will tell you when it expires.',
				'account.loginHint': 'The button opens a browser window — scan it with the WeChat account that manages this official account.',
				'account.loginGo': 'Open the sign-in window',
				'account.loginCheck': 'Check again',
				'account.loggingIn': 'Opening a browser to check…',
				'account.loginPopup': 'A browser window opens — do not block the pop-up.',
				'account.loginOk': 'Still signed in, ready to save',
				'account.loginStill': "Still not signed in — try again, or check the backend yourself",
				'account.lastAt': 'Last checked: {when}',

				'account.prefsTitle': 'Attach these to every draft',
				'account.prefsSub': 'Set once, stop retyping.',
				'account.byline': 'Byline',
				'account.bylinePh': 'By: Shiliu',
				'account.bylineHint': 'One line at the end of the piece. Empty means no byline.',
				'account.author': 'Author',
				'account.authorPh': 'Shiliu',
				'account.authorHint': 'The author field in WeChat. Eight characters max.',
				'account.album': 'Default album',
				'account.albumNone': 'No album',
				'account.albumPh': 'e.g. Daily notes',
				'account.albumHint': 'Leave it empty to file it nowhere.',
				'account.albumsLoad': 'Read albums from WeChat',
				'account.albumsLoading': 'Reading albums…',
				'account.albumsEmpty': "No albums found — this account may not have any yet.",
				'account.original': 'Mark as original',
				'account.originalHint': 'Sets the original flag on the draft; you can still change it before publishing.',
				'account.defaultTheme': 'Default layout',
				'account.defaultThemeHint': 'Preselected when you open Compose.',
				'account.coverMode': 'Cover',
				'account.coverAuto': "First image in the piece",
				'account.coverNone': 'No cover',
				'account.coverHint': 'Swapping the cover is easier in the WeChat backend afterwards.',
				'account.save': 'Save these settings',
				'account.saving': 'Saving…',
				'account.saved': 'Saved — this is what I will use',
				'account.unsaved': 'Unsaved changes',
				'account.saveHint': "Nothing sticks until you press save.",

				'account.viewTitle': 'Display and language',
				'account.viewSub': 'Same as the two small switches bottom left.',
				'account.themeMode': 'Theme',
				'account.themeSystem': 'System',
				'account.themeLight': 'Light',
				'account.themeDark': 'Dark',
				'account.themeHint': '"System" follows DSH itself.',
				'account.lang': 'Language',
				'account.langZh': '中文',
				'account.langEn': 'English',
				'account.langHint': 'Applies immediately — no refresh.',

				// —— history tab ——
				'history.title': 'Drafts saved',
				'history.sub': '{n} in total',
				'history.refresh': 'Refresh',
				'history.loading': 'Flipping through the records…',
				'history.failTitle': "Couldn't read the records",
				'history.saved': 'Saved',
				'history.failed': 'Failed',
				'history.untitled': '(no title)',
				'history.open': 'Open',
				'history.close': 'Close',
				'history.reuse': 'Keep editing',
				'history.del': 'Delete',
				'history.delAsk': 'Delete this record? Only the record goes — the draft stays in WeChat.',
				'history.deleted': 'Record deleted',
				'history.emptyTitle': 'Nothing saved yet',
				'history.emptyBody': 'Paste something in Compose, lay it out, save it to drafts — then it shows up here.',
				'history.emptyCta': 'Compose something',
				'history.opening': 'Opening…',
				'history.noDetail': 'No body was kept for this one',
				'history.appmsgid': 'Draft {id}',
				'history.byTemplate': 'Layout: {name}',
				'history.reseeded': 'Brought the content back — keep editing',

				// —— errors ——
				'err.network': "Can't reach the plugin service",
				'err.networkHint': 'Check that DSH is still running, then hit "Try again".',
				'err.login': 'WeChat wants you to sign in again',
				'err.loginHint': 'Press "Open the sign-in window"; after the scan the step resumes by itself.',
				'err.busy': 'Another draft is still saving',
				'err.busyHint': 'Wait for it to finish (usually a minute or two), then save this one.',
				'err.extract': "That article's layout could not be read",
				'err.extractHint': "Maybe the link is not an article, or it needs a login. Try another one — or let me design it.",
				'err.tooLarge': 'That image is too large',
				'err.tooLargeHint': 'Keep each image under 8MB — shrink it and retry.',
				'err.server': 'The service hit an error',
				'err.serverHint': 'Try again; if it keeps failing, send this message to whoever maintains the plugin.',
				'err.generic': 'This step did not work',
				'err.genericHint': 'Try again; if it keeps failing, send the raw line below to whoever maintains the plugin.',

				// —— odds and ends ——
				'common.retry': 'Try again',
				'common.cancel': 'Never mind',
				'common.dismiss': 'Got it',
				'common.later': 'Later',

				// —— time ——
				'time.justNow': 'just now',
				'time.minAgo': '{n} min ago',
				'time.hourAgo': '{n} h ago',
				'time.dayAgo': '{n} d ago',
			},
		}

		// ════════════════════════════════════════════════════════════════════
		// 语言：默认跟宿主，手动切过就记住
		// ════════════════════════════════════════════════════════════════════
		let currentLang = 'zh'

		/** 把 'zh-CN' / 'en_US' / 'EN' 之类统一成 'zh' | 'en'，认不出来就 null */
		function normalizeLang(value) {
			const text = String(value || '').toLowerCase()
			if (!text) return null
			if (text.startsWith('zh')) return 'zh'
			if (text.startsWith('en')) return 'en'
			return null
		}

		/** 浏览器语言兜底 */
		function guessLang() {
			try {
				return normalizeLang(navigator.language || (navigator.languages || [])[0]) || 'zh'
			} catch (err) {
				return 'zh'
			}
		}

		/** 取文案；缺 key 时回落中文，再回落 key 本身，永远不炸 */
		function t(key, vars) {
			const table = TEXT[currentLang] || TEXT.zh
			let text = table[key]
			if (text == null) text = TEXT.zh[key]
			if (text == null) text = String(key)
			if (!vars) return text
			return String(text).replace(/\{(\w+)\}/g, (whole, name) => (vars[name] == null ? whole : String(vars[name])))
		}

		/** 主题名/描述这类 {zh,en} 结构按当前语言取，也容忍纯字符串 */
		function pickLocalized(value, lang) {
			if (value == null) return ''
			if (typeof value === 'string') return value
			const want = lang || currentLang
			return value[want] || value.zh || value.en || ''
		}

		// ════════════════════════════════════════════════════════════════════
		// 宿主快照：明暗 + 语言，模块级存一份，面板订阅后重渲染
		// ════════════════════════════════════════════════════════════════════
		const hostState = { dark: false, pref: 'system', hostLang: null }
		const hostListeners = new Set()
		let hostWatchersStarted = false

		function notifyHost() {
			hostListeners.forEach((fn) => {
				try {
					fn()
				} catch (err) {
					/* 订阅者自己出问题不影响别人 */
				}
			})
		}

		function useHostState() {
			const [snap, setSnap] = useState(() => ({ ...hostState }))
			useEffect(() => {
				const fn = () => setSnap({ ...hostState })
				hostListeners.add(fn)
				fn()
				return () => hostListeners.delete(fn)
			}, [])
			return snap
		}

		/** 'rgb(31, 28, 24)' / '#1f1c18' → [r,g,b] */
		function parseColor(raw) {
			const text = String(raw || '').trim()
			if (!text) return null
			const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
			if (hex) {
				const body = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1]
				return [parseInt(body.slice(0, 2), 16), parseInt(body.slice(2, 4), 16), parseInt(body.slice(4, 6), 16)]
			}
			const rgb = text.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
			if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
			return null
		}

		/** 宿主底色亮度：DSH 会在根节点暴露 --dsw-alias-bg-base */
		function readCssVarDark() {
			try {
				const raw = getComputedStyle(document.documentElement).getPropertyValue('--dsw-alias-bg-base')
				const rgb = parseColor(raw)
				if (!rgb) return null
				const luma = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255
				return luma < 0.45
			} catch (err) {
				return null
			}
		}

		/** 宿主可能只把主题写在 class / data-theme / 内联 style 上 */
		function readDomThemeDark() {
			try {
				const el = document.documentElement
				const hay = [el.className || '', el.getAttribute('data-theme') || '', el.getAttribute('data-scheme') || '', el.getAttribute('style') || ''].join(' ').toLowerCase()
				if (/(^|[\s"'\-])(dark|night)([\s"';]|$)/.test(hay)) return true
				if (/(^|[\s"'\-])(light|day)([\s"';]|$)/.test(hay)) return false
			} catch (err) {
				/* 忽略 */
			}
			return null
		}

		/** 读宿主 theme 服务：getTheme() → {preference, active:{colorScheme,...}} */
		function readServiceTheme() {
			const theme = service('theme')
			if (!theme) return null
			let snap = null
			try {
				if (typeof theme.getTheme === 'function') snap = theme.getTheme()
				else if (typeof theme.getSnapshot === 'function') snap = theme.getSnapshot()
				else if (theme.current) snap = theme.current
			} catch (err) {
				return null
			}
			if (!snap || typeof snap !== 'object') return null
			const pref = normalizeScheme(snap.preference) || normalizeScheme(snap.scheme)
			const scheme = normalizeScheme(snap.active && snap.active.colorScheme) || normalizeScheme(snap.colorScheme) || normalizeScheme(snap.active)
			return { pref: pref || 'system', scheme }
		}

		function normalizeScheme(value) {
			const text = String(value || '').toLowerCase()
			if (text === 'dark' || text === 'light' || text === 'system') return text
			return null
		}

		function browserDark() {
			try {
				return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
			} catch (err) {
				return false
			}
		}

		/** 判定宿主要不要暗色：CSS 变量 → DOM 标记 → theme 服务 → 系统 */
		function detectHostDark() {
			const fromVar = readCssVarDark()
			if (fromVar !== null) return fromVar
			const fromDom = readDomThemeDark()
			if (fromDom !== null) return fromDom
			const snap = readServiceTheme()
			if (snap) {
				if (snap.pref === 'dark') return true
				if (snap.pref === 'light') return false
				if (snap.scheme === 'dark') return true
				if (snap.scheme === 'light') return false
			}
			return browserDark()
		}

		function refreshHostSnapshot() {
			const dark = detectHostDark()
			const themeSnap = readServiceTheme()
			const pref = (themeSnap && themeSnap.pref) || 'system'
			let changed = false
			if (dark !== hostState.dark) {
				hostState.dark = dark
				changed = true
			}
			if (pref !== hostState.pref) {
				hostState.pref = pref
				changed = true
			}
			if (changed) notifyHost()
		}

		/** 宿主 locale 服务：候选 API 都试一遍，认不出来就留 null 走浏览器语言 */
		function readServiceLocale() {
			const locale = service('locale')
			let raw = null
			try {
				if (locale) {
					if (typeof locale.getLocale === 'function') raw = locale.getLocale()
					else if (typeof locale.getSnapshot === 'function') {
						const snap = locale.getSnapshot()
						raw = snap && (snap.active || snap.locale || snap.lang)
					} else if (typeof locale.getLang === 'function') raw = locale.getLang()
					else if (typeof locale.current === 'string') raw = locale.current
					else if (typeof locale.preference === 'string') raw = locale.preference
				}
			} catch (err) {
				raw = null
			}
			const next = normalizeLang(raw) || null
			if (next !== hostState.hostLang) {
				hostState.hostLang = next
				notifyHost()
			}
			return next
		}

		/** 只在 apply() 里启动一次：监听宿主换肤/换语言 */
		function startHostWatchers() {
			if (hostWatchersStarted || typeof window === 'undefined' || typeof document === 'undefined') return
			hostWatchersStarted = true
			hostState.dark = detectHostDark()
			const themeSnap = readServiceTheme()
			hostState.pref = (themeSnap && themeSnap.pref) || 'system'
			readServiceLocale()

			const sync = () => refreshHostSnapshot()

			try {
				const observer = new MutationObserver(sync)
				observer.observe(document.documentElement, {
					attributes: true,
					attributeFilter: ['class', 'style', 'data-theme', 'data-scheme'],
				})
			} catch (err) {
				/* 老引擎没有 MutationObserver 就靠轮询 */
			}

			try {
				const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null
				if (media) {
					if (typeof media.addEventListener === 'function') media.addEventListener('change', sync)
					else if (typeof media.addListener === 'function') media.addListener(sync)
				}
			} catch (err) {
				/* 忽略 */
			}

			// 宿主换肤有时只替换样式表里的变量，DOM 不变，所以留一个低频兜底
			try {
				setInterval(() => {
					refreshHostSnapshot()
					readServiceLocale()
				}, 2500)
			} catch (err) {
				/* 忽略 */
			}
		}

		/** 取宿主服务；没有插件上下文或宿主没开这个服务时返回 null */
		function service(name) {
			try {
				if (!pluginCtx || typeof pluginCtx.get !== 'function') return null
				return pluginCtx.get(name) || null
			} catch (err) {
				return null
			}
		}

		/** 把宿主 theme/locale 的变化接进来（apply 时调一次） */
		function listenHostEvents(ctx) {
			if (!ctx || typeof ctx.on !== 'function') return
			try {
				ctx.on('theme/change', () => refreshHostSnapshot())
			} catch (err) {
				/* 宿主没有这个事件就算了 */
			}
			try {
				ctx.on('locale/change', () => readServiceLocale())
			} catch (err) {
				/* 同上 */
			}
		}
		// ════════════════════════════════════════════════════════════════════
		// 样式：一张摊开的稿纸。手绘感全部来自纯 CSS ——
		// 不规则圆角、墨色描边代替投影、胶带、虚线、贴纸、印章。
		// ════════════════════════════════════════════════════════════════════
		const CSS = `
@font-face{
	font-family:'Shiliu Hand';
	src:url('/shiliu/fonts/shiliu-hand.woff2') format('woff2');
	font-display:swap;font-weight:400;font-style:normal;
}

.sla-root{
	--sl-sans:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Noto Sans SC','Microsoft YaHei',system-ui,sans-serif;
	--sl-hand:'Shiliu Hand','Kaiti SC','STKaiti','KaiTi','楷体','Ma Shan Zheng',cursive,serif;
	--sl-serif:'Songti SC','STSong',Georgia,'Noto Serif SC',serif;

	/* 手绘圆角：大块用 255px 那种夸张的不对称，小块收敛一点 */
	--sl-r-lg:255px 15px 225px 15px / 15px 225px 15px 255px;
	--sl-r-card:26px 9px 28px 10px / 10px 28px 9px 26px;
	--sl-r-sm:11px 4px 12px 5px / 5px 12px 4px 11px;

	position:relative;display:flex;flex-direction:column;
	width:100%;height:100%;min-height:100%;overflow:hidden;
	font-family:var(--sl-sans);font-size:14px;line-height:1.62;
	color:var(--sl-ink);background-color:var(--sl-bg);background-image:var(--sl-desk);
	-webkit-font-smoothing:antialiased;
}
.sla-root *{box-sizing:border-box}
.sla-root button{font:inherit;color:inherit}
.sla-root a{color:inherit}
.sla-root :focus-visible{outline:2px dashed var(--sl-accent);outline-offset:2px}
.sla-root ::selection{background:var(--sl-accent-soft);color:var(--sl-ink)}

/* ── 两套颜色：亮色是暖米纸，暗色是暖黑桌面，不是反色 ───────────────── */
.sla-root[data-theme='light']{
	--sl-desk:
		radial-gradient(1200px 620px at 8% -12%, rgba(255,255,255,.72), transparent 62%),
		radial-gradient(900px 520px at 108% -4%, rgba(224,122,95,.10), transparent 60%),
		repeating-linear-gradient(0deg, rgba(150,126,88,.05) 0 1px, transparent 1px 30px);
	--sl-bg:#f4ead6;
	--sl-bg-2:#faf2e0;
	--sl-paper:#fffdf7;
	--sl-paper-2:#fdf7e9;
	--sl-ink:#3b332a;
	--sl-ink-2:#5f5343;
	--sl-ink-3:#8a7b63;
	--sl-ink-4:#b3a58c;
	--sl-line:#3b332a;
	--sl-line-soft:#d8c5a2;
	--sl-accent:#e07a5f;
	--sl-accent-2:#c25f42;
	--sl-accent-soft:#fbe7df;
	--sl-tape:rgba(233,208,154,.68);
	--sl-note:#fdf1c9;
	--sl-note-line:#d8a944;
	--sl-ok:#4f7a4c;
	--sl-ok-soft:#e9f1e3;
	--sl-bad:#b64b3e;
	--sl-bad-soft:#fbe4df;
	--sl-shadow:3px 3px 0 rgba(60,45,20,.12);
	--sl-shadow-soft:2px 2px 0 rgba(60,45,20,.07);
	--sl-sheet:#ffffff;
	--sl-sheet-ink:#3b332a;
	--sl-sheet-line:#dcd0b8;
}
.sla-root[data-theme='dark']{
	--sl-desk:
		radial-gradient(1200px 620px at 8% -12%, rgba(90,78,60,.32), transparent 62%),
		radial-gradient(900px 520px at 108% -4%, rgba(240,161,132,.10), transparent 60%),
		repeating-linear-gradient(0deg, rgba(255,240,210,.022) 0 1px, transparent 1px 30px);
	--sl-bg:#1f1c18;
	--sl-bg-2:#242019;
	--sl-paper:#2a2621;
	--sl-paper-2:#322d26;
	--sl-ink:#efe6d6;
	--sl-ink-2:#d6c9b1;
	--sl-ink-3:#a8997f;
	--sl-ink-4:#83765f;
	--sl-line:#e2d4b6;
	--sl-line-soft:#4c4438;
	--sl-accent:#f0a184;
	--sl-accent-2:#d98a6c;
	--sl-accent-soft:rgba(240,161,132,.16);
	--sl-tape:rgba(196,166,108,.30);
	--sl-note:#3b3324;
	--sl-note-line:#a8894a;
	--sl-ok:#a8cfa0;
	--sl-ok-soft:rgba(168,207,160,.13);
	--sl-bad:#ef9c8c;
	--sl-bad-soft:rgba(239,156,140,.14);
	--sl-shadow:3px 3px 0 rgba(0,0,0,.34);
	--sl-shadow-soft:2px 2px 0 rgba(0,0,0,.24);
	--sl-sheet:#f8f4ea;
	--sl-sheet-ink:#2f2a23;
	--sl-sheet-line:#d8cbb2;
	color-scheme:dark;
}

/* ── 顶栏：logo + 标语 + 四个开关 ───────────────────────────────────── */
.sla-hero{
	flex:none;display:flex;align-items:center;gap:18px;flex-wrap:wrap;
	padding:18px 26px 12px;
}
.sla-brand{display:flex;align-items:center;gap:14px;min-width:0}
.sla-logo{display:block;height:56px;width:auto;max-width:min(340px,46vw);object-fit:contain;user-select:none}
.sla-brandtag{
	font-family:var(--sl-hand);font-size:14px;letter-spacing:.4px;color:var(--sl-ink-3);
	transform:rotate(-1deg);max-width:46ch;
}
.sla-topright{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}

.sla-iconbtn{
	display:inline-flex;align-items:center;gap:6px;
	font-family:var(--sl-hand);font-size:13px;letter-spacing:.3px;
	padding:5px 11px;cursor:pointer;
	color:var(--sl-ink-2);background:var(--sl-paper);
	border:1.6px solid var(--sl-line-soft);border-radius:var(--sl-r-sm);
	transition:transform .1s ease,box-shadow .1s ease,border-color .12s ease,color .12s ease;
}
.sla-iconbtn:hover{border-color:var(--sl-line);color:var(--sl-ink);transform:translate(-1px,-1px);box-shadow:var(--sl-shadow-soft)}
.sla-iconbtn:active{transform:translate(1px,1px);box-shadow:none}
.sla-iconbtn[aria-pressed='true']{border-color:var(--sl-line);color:var(--sl-ink)}

.sla-dot{width:7px;height:7px;border-radius:50%;background:var(--sl-ink-4);box-shadow:0 0 0 2px var(--sl-paper);flex:none}
.sla-dot.on{background:var(--sl-ok)}
.sla-dot.off{background:var(--sl-accent)}

.sla-seal{
	display:grid;place-items:center;flex:none;
	width:36px;height:36px;padding:2px;
	border-radius:7px 10px 8px 11px;
	background:#c9523c;color:#fff8ec;
	font-family:var(--sl-hand);font-size:13px;line-height:1;letter-spacing:.5px;
	border:1.5px solid rgba(255,255,255,.38);
	box-shadow:1px 2px 0 rgba(90,30,20,.28);
	transform:rotate(-8deg);user-select:none;
}
.sla-root[data-theme='dark'] .sla-seal{background:#c9523c;color:#fff3e2}

/* ── 页签 ──────────────────────────────────────────────────────────── */
.sla-tabbar{
	flex:none;display:flex;align-items:center;gap:6px;flex-wrap:wrap;
	padding:0 26px 10px;border-bottom:2px dashed var(--sl-line-soft);
}
.sla-tab{
	font-family:var(--sl-hand);font-size:15px;letter-spacing:.6px;
	padding:5px 17px;cursor:pointer;
	color:var(--sl-ink-3);background:transparent;
	border:1.8px solid transparent;border-radius:var(--sl-r-sm);
	transition:transform .1s ease,box-shadow .1s ease,color .12s ease,background .12s ease;
}
.sla-tab:hover{color:var(--sl-ink-2);background:var(--sl-bg-2)}
.sla-tab[data-on='1']{
	color:var(--sl-ink);background:var(--sl-paper);
	border-color:var(--sl-line);box-shadow:var(--sl-shadow-soft);
	transform:rotate(-.7deg);
}
.sla-tabdot{display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--sl-accent);margin-left:6px;vertical-align:middle;opacity:0;transition:opacity .15s}
.sla-tab[data-on='1'] .sla-tabdot{opacity:1}

/* ── 三栏骨架：左边一张便签当导航，右边铺纸 ────────────────────────── */
.sla-shell{flex:1;min-height:0;display:flex}
.sla-rail{
	flex:none;width:224px;display:flex;flex-direction:column;gap:2px;
	padding:20px 12px 16px;border-right:1.8px dashed var(--sl-line-soft);
	overflow-y:auto;overflow-x:hidden;
	background:linear-gradient(180deg,rgba(255,253,247,.62),rgba(246,238,222,.42));
}
.sla-root[data-theme='dark'] .sla-rail{background:linear-gradient(180deg,rgba(42,38,33,.6),rgba(31,28,24,.48))}
.sla-railbrand{display:flex;align-items:center;gap:10px;padding:0 8px 14px}
.sla-railmark{
	flex:none;width:36px;height:36px;padding:3px;display:grid;place-items:center;
	background:var(--sl-paper);border:1.8px solid var(--sl-line);border-radius:var(--sl-r-sm);
	box-shadow:var(--sl-shadow-soft);transform:rotate(-2deg);
}
.sla-railmark img{display:block;width:100%;height:100%;object-fit:contain}
.sla-railtext{min-width:0}
.sla-railname{font-family:var(--sl-hand);font-size:17px;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sla-railpkg{margin-top:3px;font-size:9.5px;line-height:1.5;letter-spacing:.04em;color:var(--sl-ink-3)}
.sla-navgroup{padding:13px 10px 6px;font-family:var(--sl-hand);font-size:11px;letter-spacing:.18em;color:var(--sl-ink-4)}
.sla-nav{
	position:relative;display:flex;align-items:center;gap:9px;width:100%;min-height:34px;padding:5px 10px;
	border:1.6px solid transparent;border-radius:var(--sl-r-sm);background:none;
	color:var(--sl-ink-2);font-family:var(--sl-hand);font-size:15px;letter-spacing:.05em;line-height:1.3;
	transition:background .14s,border-color .14s,transform .14s,box-shadow .14s;
}
.sla-nav:hover{border-color:var(--sl-line-soft);background:var(--sl-paper);transform:rotate(-.6deg)}
.sla-nav.on{
	border:1.8px solid var(--sl-line);color:var(--sl-ink);box-shadow:var(--sl-shadow-soft);transform:rotate(-.7deg);
	background:linear-gradient(transparent 8%,var(--sl-accent-soft) 8%,var(--sl-accent-soft) 92%,transparent 92%);
}
.sla-navdot{flex:none;width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.5}
.sla-nav.on .sla-navdot{background:var(--sl-accent);opacity:1}
.sla-nav .count{
	margin-left:auto;font-family:var(--sl-sans);font-size:10.5px;color:var(--sl-ink-3);
	padding:0 4px;border:1px dashed var(--sl-line-soft);border-radius:99px;min-width:18px;text-align:center;
}
.sla-nav.on .count{color:var(--sl-accent);border-color:var(--sl-accent)}
.sla-railfoot{
	margin-top:auto;padding:12px 6px 0;border-top:1.5px dashed var(--sl-line-soft);
	display:flex;flex-direction:column;gap:7px;
}
.sla-railrow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.sla-railfoot .sla-iconbtn{font-size:12px;padding:3px 8px}
.sla-railfoot .sla-seg{gap:2px}
.sla-railfoot .sla-seg button{padding:2px 5px}
.sla-railver{font-size:10px;letter-spacing:.06em;color:var(--sl-ink-4)}

/* 页头：手写体的抬头 + 一枚小标签，跟沁园春那边是同一套排法 */
.sla-pagehead{margin:0 0 18px}
.sla-pagehead .eyebrow{
	display:inline-block;padding:2px 9px;font-family:var(--sl-hand);font-size:11px;letter-spacing:.16em;
	color:var(--sl-accent-2);border:1.4px dashed var(--sl-line-soft);border-radius:99px;
	background:var(--sl-paper);transform:rotate(-1deg);
}
.sla-pagehead h1{margin:10px 0 0;font-family:var(--sl-hand);font-size:clamp(23px,2.1vw,30px);font-weight:400;line-height:1.25;letter-spacing:.02em}
.sla-pagehead p{margin:8px 0 0;font-size:12.5px;line-height:1.8;color:var(--sl-ink-2);max-width:46em}
.sla-facts{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 18px}
.sla-fact{
	flex:1 1 calc(25% - 6px);min-width:96px;background:var(--sl-paper);
	border:1.4px solid var(--sl-line-soft);border-radius:var(--sl-r-sm);
	padding:6px 10px 7px;box-shadow:var(--sl-shadow-soft);
}
.sla-fact:nth-child(1){transform:rotate(-.5deg)}
.sla-fact:nth-child(2){transform:rotate(.4deg)}
.sla-fact:nth-child(3){transform:rotate(-.3deg)}
.sla-fact:nth-child(4){transform:rotate(.5deg)}
.sla-fact .k{display:block;font-family:var(--sl-hand);font-size:11px;color:var(--sl-ink-3);letter-spacing:.14em}
.sla-fact .v{display:block;margin-top:1px;font-size:12.5px;font-weight:600;color:var(--sl-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* 窄屏：左边那条便签改成横着的一条，别把内容挤没 */
.sla-root[data-size='compact'] .sla-shell{flex-direction:column}
.sla-root[data-size='compact'] .sla-rail{
	width:auto;flex-direction:row;align-items:center;gap:6px;
	padding:9px 12px;border-right:0;border-bottom:1.8px dashed var(--sl-line-soft);
	overflow:visible;
}
.sla-root[data-size='compact'] .sla-railbrand{padding:0 6px 0 0}
.sla-root[data-size='compact'] .sla-railtext,
.sla-root[data-size='compact'] .sla-navgroup,
.sla-root[data-size='compact'] .sla-railfoot{display:none}
.sla-root[data-size='compact'] .sla-nav{width:auto;min-height:30px;padding:3px 10px;font-size:13.5px}
.sla-root[data-size='compact'] .sla-nav .count{display:none}

/* ── 主体滚动区 ────────────────────────────────────────────────────── */
.sla-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:20px 26px 64px;scrollbar-gutter:stable}
.sla-page{width:100%;max-width:1240px;margin:0 auto}
.sla-stack{display:flex;flex-direction:column;gap:18px}
.sla-pane{display:none}
.sla-pane[data-on='1']{display:block;animation:sla-fade .18s ease}
@keyframes sla-fade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}

.sla-grid{display:grid;grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);gap:20px;align-items:start}
.sla-grid.preview-off{grid-template-columns:minmax(0,1fr)}
.sla-root[data-size='compact'] .sla-grid{grid-template-columns:minmax(0,1fr)}
/* 窄屏时预览排在粘贴框后面，别一上来就看见一张空的预览 */
.sla-root[data-size='compact'] .sla-col.preview{order:2}
.sla-col{display:flex;flex-direction:column;gap:16px;min-width:0}
.sla-col.sticky{position:sticky;top:8px}
.sla-root[data-size='compact'] .sla-col.sticky{position:static}
/* 预览列只有半张桌子宽：里面的表单和按钮别硬挤成两列 */
.sla-col.preview .sla-formrow{grid-template-columns:minmax(0,1fr)}
.sla-col.preview .sla-cardhead{flex-wrap:wrap;gap:8px}
.sla-col.preview .sla-previewtools{margin-left:auto}

/* ── 卡片：稿纸 ────────────────────────────────────────────────────── */
.sla-card{
	position:relative;background:var(--sl-paper);
	border:2px solid var(--sl-line);border-radius:var(--sl-r-card);
	box-shadow:var(--sl-shadow);
	padding:15px 18px 17px;
	transition:transform .12s ease,box-shadow .12s ease;
}
.sla-card.flat{box-shadow:var(--sl-shadow-soft);border-color:var(--sl-line-soft)}
.sla-card.lift:hover{transform:translate(-1px,-1px);box-shadow:4px 4px 0 rgba(60,45,20,.13)}
.sla-root[data-theme='dark'] .sla-card.lift:hover{box-shadow:4px 4px 0 rgba(0,0,0,.36)}
.sla-card.tape::before,
.sla-card.tape-r::after{
	content:'';position:absolute;top:-11px;width:92px;height:22px;pointer-events:none;
	background:var(--sl-tape);border-radius:2px;
	border-left:1px dashed rgba(255,255,255,.42);border-right:1px dashed rgba(255,255,255,.42);
	box-shadow:0 1px 1px rgba(60,45,20,.06);
}
.sla-card.tape::before{left:30px;transform:rotate(-2.5deg)}
.sla-card.tape-r::after{right:34px;transform:rotate(2.2deg)}

.sla-cardhead{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.sla-cardtitle{
	margin:0;font-family:var(--sl-hand);font-weight:400;font-size:19px;letter-spacing:.6px;
	color:var(--sl-ink);display:flex;align-items:center;gap:8px;
}
.sla-cardsub{font-size:12px;color:var(--sl-ink-3)}
.sla-cardbody{display:flex;flex-direction:column;gap:12px}
.sla-cardfoot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:2px dashed var(--sl-line-soft)}

.sla-kicker{
	display:flex;align-items:center;gap:8px;
	font-family:var(--sl-hand);font-size:13px;letter-spacing:.8px;color:var(--sl-ink-3);
}
.sla-kicker::after{content:'';flex:1 1 auto;height:0;border-bottom:1.4px dashed var(--sl-line-soft)}

.sla-hint{margin:0;font-size:12.5px;line-height:1.6;color:var(--sl-ink-3)}
.sla-hint.tight{margin-top:-4px}
.sla-hint.strong{color:var(--sl-ink-2)}
.sla-dash{height:0;border:0;border-bottom:2px dashed var(--sl-line-soft);margin:12px 0}

/* ── 按钮：手绘描边 + 错位投影，按下就贴到纸上 ─────────────────────── */
.sla-btn{
	display:inline-flex;align-items:center;justify-content:center;gap:8px;
	font-family:var(--sl-hand);font-size:15px;letter-spacing:.6px;
	padding:8px 20px;cursor:pointer;
	color:var(--sl-ink);background:var(--sl-paper);
	border:2px solid var(--sl-line);border-radius:var(--sl-r-lg);
	box-shadow:var(--sl-shadow);
	transition:transform .1s ease,box-shadow .1s ease,background .12s ease,color .12s ease;
	white-space:nowrap;
}
.sla-btn:hover{transform:translate(-1px,-1px);box-shadow:4px 4px 0 rgba(60,45,20,.14)}
.sla-btn:active{transform:translate(3px,3px);box-shadow:0 0 0 rgba(0,0,0,0);transition-duration:.06s}
.sla-root[data-theme='dark'] .sla-btn:hover{box-shadow:4px 4px 0 rgba(0,0,0,.36)}
.sla-btn.primary{background:var(--sl-accent);border-color:var(--sl-accent-2);color:#fffdf7;text-shadow:0 1px 0 rgba(120,50,30,.18)}
.sla-btn.primary:hover{background:var(--sl-accent-2)}
.sla-root[data-theme='dark'] .sla-btn.primary{color:#241a14;text-shadow:none}
.sla-btn.ghost{background:transparent;border-color:var(--sl-line-soft);box-shadow:none;color:var(--sl-ink-2)}
.sla-btn.ghost:hover{border-color:var(--sl-line);color:var(--sl-ink);box-shadow:var(--sl-shadow-soft);transform:translate(-1px,-1px)}
.sla-btn.sm{font-size:13px;padding:4px 12px;border-width:1.6px;box-shadow:var(--sl-shadow-soft)}
.sla-btn.sm:active{transform:translate(2px,2px)}
.sla-btn.danger{color:var(--sl-bad);border-color:var(--sl-bad);background:var(--sl-bad-soft)}
.sla-btn.block{width:100%}
.sla-btn[disabled],.sla-btn[aria-busy='1']{cursor:default;opacity:.72;transform:none!important;box-shadow:var(--sl-shadow-soft)}
.sla-btnrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap}

/* ── 贴纸 / 小标签 ─────────────────────────────────────────────────── */
.sla-sticker{
	display:inline-flex;align-items:center;gap:5px;
	font-family:var(--sl-hand);font-size:12px;letter-spacing:.4px;
	padding:1px 9px;color:var(--sl-ink-2);background:var(--sl-paper-2);
	border:1.4px solid var(--sl-line-soft);border-radius:9px 3px 10px 4px / 4px 10px 3px 9px;
	transform:rotate(-1.2deg);white-space:nowrap;
}
.sla-sticker.accent{color:var(--sl-accent-2);border-color:var(--sl-accent);background:var(--sl-accent-soft)}
.sla-sticker.ok{color:var(--sl-ok);border-color:var(--sl-ok);background:var(--sl-ok-soft)}
.sla-sticker.bad{color:var(--sl-bad);border-color:var(--sl-bad);background:var(--sl-bad-soft)}

/* ── 表单 ──────────────────────────────────────────────────────────── */
.sla-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.sla-label{font-family:var(--sl-hand);font-size:13px;letter-spacing:.5px;color:var(--sl-ink-2)}
.sla-label .opt{font-family:var(--sl-sans);font-size:11px;color:var(--sl-ink-4);margin-left:6px;letter-spacing:0}
.sla-input,.sla-textarea,.sla-select{
	width:100%;min-width:0;font:inherit;font-size:13.5px;color:var(--sl-ink);
	background:var(--sl-paper);padding:7px 11px;
	border:1.6px solid var(--sl-line-soft);border-radius:var(--sl-r-sm);
	outline:none;transition:border-color .12s ease,box-shadow .12s ease;
}
.sla-input::placeholder,.sla-textarea::placeholder{color:var(--sl-ink-4)}
.sla-input:focus,.sla-textarea:focus,.sla-select:focus{border-color:var(--sl-accent);box-shadow:0 0 0 3px var(--sl-accent-soft)}
.sla-textarea{resize:vertical;min-height:64px;line-height:1.6}
.sla-select{appearance:none;background-image:linear-gradient(45deg,transparent 50%,var(--sl-ink-3) 50%),linear-gradient(135deg,var(--sl-ink-3) 50%,transparent 50%);background-position:calc(100% - 15px) 52%,calc(100% - 10px) 52%;background-size:5px 5px,5px 5px;background-repeat:no-repeat;padding-right:30px}
.sla-formrow{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.sla-root[data-size='compact'] .sla-formrow{grid-template-columns:1fr}

.sla-switch{
	position:relative;flex:none;width:48px;height:25px;padding:0;cursor:pointer;
	background:var(--sl-paper-2);border:2px solid var(--sl-line-soft);
	border-radius:14px 5px 15px 6px / 6px 15px 5px 14px;
	transition:background .14s ease,border-color .14s ease;
}
.sla-switch i{position:absolute;top:2px;left:2px;width:17px;height:17px;border-radius:50%;background:var(--sl-ink-4);transition:left .14s ease,background .14s ease}
.sla-switch.on{background:var(--sl-accent-soft);border-color:var(--sl-accent)}
.sla-switch.on i{left:25px;background:var(--sl-accent)}
.sla-switchrow{display:flex;align-items:flex-start;gap:12px;justify-content:space-between}
.sla-switchrow .sla-field{flex:1 1 auto}

.sla-seg{
	display:inline-flex;gap:2px;padding:2px;
	background:var(--sl-paper-2);border:1.6px solid var(--sl-line-soft);border-radius:var(--sl-r-sm);
}
.sla-seg button{
	font-family:var(--sl-hand);font-size:13px;letter-spacing:.4px;
	padding:3px 11px;cursor:pointer;border:0;background:transparent;
	color:var(--sl-ink-3);border-radius:9px 4px 10px 4px;
	transition:background .12s ease,color .12s ease,box-shadow .12s ease;
}
.sla-seg button:hover{color:var(--sl-ink)}
.sla-seg button.on{background:var(--sl-paper);color:var(--sl-ink);box-shadow:var(--sl-shadow-soft)}

.sla-sizeseg{gap:0;padding:1.5px;border-width:1.4px}
.sla-sizeseg button{padding:3px 6px;font-size:13px;line-height:0}
.sla-sizeseg button svg{width:13px;height:13px}
.sla-root[data-size='compact'] .sla-sizeseg{display:none}
.sla-chiprow{display:flex;gap:6px;flex-wrap:wrap}
.sla-chip{
	font-family:var(--sl-hand);font-size:12.5px;padding:2px 10px;cursor:pointer;
	color:var(--sl-ink-2);background:var(--sl-paper-2);
	border:1.4px solid var(--sl-line-soft);border-radius:9px 3px 10px 4px / 4px 10px 3px 9px;
}
.sla-chip:hover{color:var(--sl-ink);border-color:var(--sl-line)}
.sla-chip.on{color:var(--sl-accent-2);border-color:var(--sl-accent);background:var(--sl-accent-soft)}

/* ── 粘贴框：带横线的稿纸 ──────────────────────────────────────────── */
.sla-paste{
	position:relative;padding:9px 12px 6px;
	background-color:var(--sl-paper-2);
	background-image:repeating-linear-gradient(180deg,transparent 0 27px,rgba(150,126,88,.17) 27px 28px);
	border:2px dashed var(--sl-line-soft);border-radius:var(--sl-r-lg);
	transition:border-color .14s ease,background-color .14s ease,box-shadow .14s ease;
}
.sla-paste:focus-within{border-color:var(--sl-accent);border-style:solid;box-shadow:0 0 0 3px var(--sl-accent-soft)}
.sla-paste.drag{border-color:var(--sl-accent);border-style:dashed;background-color:var(--sl-accent-soft)}
.sla-paste.drag::after{
	content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;
	background:repeating-linear-gradient(-45deg,var(--sl-accent-soft) 0 10px,transparent 10px 20px);opacity:.5;
}
.sla-pastetext{
	display:block;width:100%;min-height:272px;padding:0 2px;
	font-family:var(--sl-sans);font-size:15px;line-height:28px;letter-spacing:.01em;
	color:var(--sl-ink);background:transparent;border:0;outline:none;resize:vertical;
}
.sla-pastetext::placeholder{color:var(--sl-ink-4)}
.sla-dropflag{
	position:absolute;inset:auto 0 8px 0;text-align:center;
	font-family:var(--sl-hand);font-size:13px;color:var(--sl-accent-2);pointer-events:none;
}
.sla-pastefoot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px}
.sla-pastefoot .sla-count{margin-left:auto;font-size:12px;color:var(--sl-ink-4);font-variant-numeric:tabular-nums}

/* ── 参考文章（可折叠）────────────────────────────────────────────── */
.sla-ref{border:0;background:transparent;padding:0}
.sla-refhead{
	display:flex;align-items:center;gap:8px;width:100%;padding:2px 0;
	background:transparent;border:0;cursor:pointer;text-align:left;
	font-family:var(--sl-sans);font-size:12.5px;color:var(--sl-ink-3);
	transition:color .12s ease;
}
.sla-refhead:hover{color:var(--sl-ink-2)}
.sla-refhead .caret{display:inline-block;transition:transform .16s ease;font-size:10px;opacity:.8}
.sla-ref.is-open .sla-refhead .caret{transform:rotate(90deg)}
.sla-ref.is-open .sla-refhead{color:var(--sl-ink-2)}
.sla-refbody{display:none;flex-direction:column;gap:10px;padding:10px 0 2px}
.sla-ref.is-open .sla-refbody{display:flex}

/* ── 版式卡片 ──────────────────────────────────────────────────────── */
.sla-themes{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.sla-root[data-size='compact'] .sla-themes{grid-template-columns:1fr 1fr}
.sla-theme{
	position:relative;text-align:left;cursor:pointer;
	padding:9px 11px 10px;
	color:var(--sl-ink);background:var(--sl-paper);
	border:1.8px solid var(--sl-line-soft);border-radius:var(--sl-r-sm);
	transition:transform .12s ease,box-shadow .12s ease,border-color .12s ease,opacity .16s ease;
}
.sla-theme:hover{transform:translate(-1px,-1px);box-shadow:var(--sl-shadow-soft);border-color:var(--sl-line)}
.sla-theme.on{
	border:2.4px solid var(--sl-line);box-shadow:var(--sl-shadow);
	transform:rotate(-.9deg);
}
.sla-theme.is-off{opacity:.42;filter:saturate(.55);cursor:default}
.sla-swatches{display:flex;gap:4px;margin-bottom:6px}
.sla-swatch{width:15px;height:15px;border-radius:5px 2px 6px 3px;border:1.3px solid rgba(60,45,20,.32)}
.sla-themename{margin-right:7px;font-family:var(--sl-hand);font-size:15px;letter-spacing:.4px;line-height:1.3}
.sla-themedesc{font-size:11.5px;line-height:1.45;color:var(--sl-ink-3);margin-top:2px}
.sla-themetick{
	position:absolute;top:-8px;right:-7px;width:20px;height:20px;
	display:grid;place-items:center;border-radius:7px 2px 8px 3px;
	background:var(--sl-accent);color:#fffdf7;font-size:11px;font-family:var(--sl-hand);
	transform:rotate(7deg);box-shadow:1px 1px 0 rgba(60,45,20,.16);
}
.sla-themelock{
	margin-top:8px;padding:7px 10px;font-size:12px;color:var(--sl-ink-3);
	border:1.6px dashed var(--sl-line-soft);border-radius:var(--sl-r-sm);
	display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--sl-bg-2);
}

/* ── 预览 ──────────────────────────────────────────────────────────── */
.sla-previewtools{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sla-sheetwrap{
	display:flex;justify-content:center;padding:4px 0 2px;
	background-image:repeating-linear-gradient(90deg,transparent 0 11px,rgba(150,126,88,.06) 11px 12px);
	border-radius:var(--sl-r-sm);
}
.sla-sheet{
	width:100%;padding:20px 18px 26px;overflow:hidden;
	background:var(--sl-sheet);color:var(--sl-sheet-ink);
	border:1.5px solid var(--sl-sheet-line);
	border-radius:9px 3px 10px 4px / 4px 10px 3px 9px;
	box-shadow:0 10px 26px rgba(60,45,20,.10);
	font-family:var(--sl-sans);font-size:15px;line-height:1.75;
}
.sla-root[data-theme='dark'] .sla-sheet{box-shadow:0 10px 26px rgba(0,0,0,.38)}
.sla-sheet.phone{max-width:375px}
.sla-sheet.wide{max-width:677px}
.sla-sheet *{max-width:100%!important;box-sizing:border-box}
.sla-sheet img{height:auto;max-width:100%!important}
.sla-sheet svg{max-width:100%!important}
.sla-sheet p,.sla-sheet section,.sla-sheet div,.sla-sheet span,.sla-sheet li{overflow-wrap:anywhere}
.sla-sheet a{color:inherit;text-decoration:none}
.sla-sheet h1,.sla-sheet h2,.sla-sheet h3{margin:.6em 0 .4em}
.sla-sheet blockquote{margin:.8em 0;padding:2px 0 2px 12px;border-left:3px solid currentColor;opacity:.9}
.sla-sheet table{border-collapse:collapse;width:100%!important}

.sla-warns{display:flex;flex-direction:column;gap:7px;margin-bottom:2px}
.sla-warn{
	position:relative;padding:7px 11px 7px 28px;font-size:12.5px;line-height:1.55;
	background:var(--sl-note);color:var(--sl-ink);
	border:1.4px solid var(--sl-note-line);border-radius:10px 4px 11px 5px / 5px 11px 4px 10px;
	transform:rotate(-.35deg);box-shadow:1px 1px 0 rgba(60,45,20,.06);
}
.sla-warn:nth-child(even){transform:rotate(.4deg)}
.sla-warn::before{
	content:'';position:absolute;left:10px;top:12px;width:7px;height:7px;border-radius:50%;
	background:var(--sl-note-line);
}

.sla-emptysheet{
	display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center;
	padding:26px 20px 30px;
	border:2px dashed var(--sl-line-soft);border-radius:var(--sl-r-card);
	background:var(--sl-paper-2);
}
.sla-emptyart{
	position:relative;width:76px;height:108px;margin-bottom:2px;
	border:2px solid var(--sl-line-soft);border-radius:12px 5px 13px 6px / 6px 13px 5px 12px;
	transform:rotate(-2.4deg);background:var(--sl-paper);
	background-image:repeating-linear-gradient(180deg,transparent 0 15px,rgba(150,126,88,.2) 15px 16px);
	background-position:0 14px;box-shadow:var(--sl-shadow-soft);
}
.sla-emptyart::before{content:'';position:absolute;top:6px;left:50%;transform:translateX(-50%);width:22px;height:3px;border-radius:2px;background:var(--sl-line-soft)}
.sla-emptyart::after{
	content:'';position:absolute;right:-9px;top:26px;width:26px;height:26px;
	border-radius:50%;background:var(--sl-accent-soft);border:1.6px dashed var(--sl-accent);
}
.sla-emptytitle{margin:0;font-family:var(--sl-hand);font-weight:400;font-size:18px;letter-spacing:.5px}
.sla-emptybody{margin:0;font-size:12.5px;line-height:1.6;color:var(--sl-ink-3);max-width:34ch}
.sla-steps{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;margin-top:2px}
.sla-steps span{font-family:var(--sl-hand);font-size:12.5px;color:var(--sl-ink-4)}

/* ── 空状态（整页）────────────────────────────────────────────────── */
.sla-empty{
	display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center;
	padding:44px 26px 48px;
	border:2px dashed var(--sl-line-soft);border-radius:var(--sl-r-card);
	background:var(--sl-paper-2);
}
.sla-empty .sla-emptytitle{font-size:21px}

/* ── 进度条 ────────────────────────────────────────────────────────── */
.sla-progress{
	display:flex;flex-direction:column;gap:8px;
	padding:12px 14px;background:var(--sl-paper-2);
	border:1.8px solid var(--sl-line);border-radius:var(--sl-r-sm);
}
.sla-progresshead{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sla-progresshead .title{font-family:var(--sl-hand);font-size:15px;letter-spacing:.4px}
.sla-progresshead .pct{margin-left:auto;font-size:12px;color:var(--sl-ink-3);font-variant-numeric:tabular-nums}
.sla-progresslabel{font-size:12.5px;color:var(--sl-ink-2);min-height:1.5em}
.sla-progressbar{
	position:relative;height:14px;overflow:hidden;
	background:var(--sl-paper);border:2px solid var(--sl-line);
	border-radius:9px 3px 10px 4px / 4px 10px 3px 9px;
}
.sla-progressbar i{
	display:block;height:100%;width:0;
	background-image:repeating-linear-gradient(-45deg,var(--sl-accent) 0 8px,var(--sl-accent-2) 8px 16px);
	background-size:23px 23px;
	transition:width .45s cubic-bezier(.2,.8,.3,1);
	animation:sla-stripe .9s linear infinite;
}
@keyframes sla-stripe{from{background-position:0 0}to{background-position:23px 0}}
.sla-progresstrail{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:11.5px;color:var(--sl-ink-4)}
.sla-progresstrail span::before{content:'·';margin-right:5px;opacity:.6}

.sla-pencil{
	display:inline-block;width:56px;height:3px;border-radius:2px;vertical-align:middle;
	background-image:repeating-linear-gradient(90deg,var(--sl-accent) 0 7px,transparent 7px 13px);
	animation:sla-pencilrun .82s linear infinite;
}
@keyframes sla-pencilrun{to{background-position-x:13px}}

/* ── 提示 / 错误 / 登录 / 成功 ─────────────────────────────────────── */
.sla-alert{
	display:flex;flex-direction:column;gap:9px;padding:13px 15px;
	background:var(--sl-bad-soft);border:2px solid var(--sl-bad);
	border-radius:var(--sl-r-card);
}
.sla-alert.login{background:var(--sl-accent-soft);border-color:var(--sl-accent)}
.sla-alerthead{display:flex;align-items:center;gap:8px;font-family:var(--sl-hand);font-size:16px;letter-spacing:.4px;color:var(--sl-bad)}
.sla-alert.login .sla-alerthead{color:var(--sl-accent-2)}
.sla-alertbody{margin:0;font-size:13px;line-height:1.65;color:var(--sl-ink-2)}
.sla-alertacts{display:flex;align-items:center;gap:9px;flex-wrap:wrap}

.sla-success{
	display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;
	padding:30px 24px 32px;
	background:var(--sl-paper);
	border:2px solid var(--sl-ok);border-radius:var(--sl-r-card);
	box-shadow:var(--sl-shadow);
}
.sla-successmark{
	display:grid;place-items:center;width:46px;height:46px;border-radius:14px 5px 15px 6px;
	background:var(--sl-ok-soft);border:2px solid var(--sl-ok);color:var(--sl-ok);
	font-family:var(--sl-hand);font-size:23px;transform:rotate(-4deg);
}
.sla-successtitle{margin:0;font-family:var(--sl-hand);font-weight:400;font-size:22px;letter-spacing:.6px}
.sla-successbody{margin:0;font-size:13px;color:var(--sl-ink-2);max-width:44ch;line-height:1.6}

/* ── 列表（版式 / 历史）───────────────────────────────────────────── */
.sla-list{display:flex;flex-direction:column;gap:10px}
.sla-item{
	display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;
	padding:11px 13px;background:var(--sl-paper);
	border:1.8px solid var(--sl-line-soft);border-radius:var(--sl-r-sm);
	transition:transform .12s ease,box-shadow .12s ease,border-color .12s ease;
}
.sla-item.clickable{cursor:pointer}
.sla-item:hover{border-color:var(--sl-line);transform:translate(-1px,-1px);box-shadow:var(--sl-shadow-soft)}
.sla-itemmain{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:3px}
.sla-itemtitle{
	display:flex;align-items:center;gap:8px;flex-wrap:wrap;
	font-family:var(--sl-hand);font-size:15.5px;letter-spacing:.3px;color:var(--sl-ink);
}
.sla-itemtitle .text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.sla-itemmeta{display:flex;gap:4px 10px;flex-wrap:wrap;font-size:11.8px;color:var(--sl-ink-3)}
.sla-itemacts{display:flex;align-items:center;gap:7px;flex-wrap:wrap}

.sla-badge{
	display:inline-flex;align-items:center;gap:4px;flex:none;
	font-family:var(--sl-hand);font-size:11.5px;letter-spacing:.3px;padding:0 7px;
	color:var(--sl-ink-2);background:var(--sl-paper-2);
	border:1.4px solid var(--sl-line-soft);border-radius:9px 3px 10px 4px / 4px 10px 3px 9px;
}
.sla-badge.ok{color:var(--sl-ok);border-color:var(--sl-ok);background:var(--sl-ok-soft)}
.sla-badge.fail{color:var(--sl-bad);border-color:var(--sl-bad);background:var(--sl-bad-soft)}
.sla-badge.kind{color:var(--sl-ink-3)}

/* 就地二次确认 */
.sla-confirm{
	display:flex;align-items:center;gap:10px;flex-wrap:wrap;
	padding:8px 11px;font-size:12.5px;color:var(--sl-ink-2);
	background:var(--sl-bad-soft);border:1.6px dashed var(--sl-bad);border-radius:var(--sl-r-sm);
}
.sla-confirm .acts{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}

/* ── 欢迎卡 ────────────────────────────────────────────────────────── */
.sla-onboard{background:var(--sl-paper);border:2px solid var(--sl-line);border-radius:var(--sl-r-card);box-shadow:var(--sl-shadow);padding:16px 18px 18px;position:relative}
.sla-onboard::before{
	content:'';position:absolute;left:26px;top:-11px;width:96px;height:22px;background:var(--sl-tape);
	transform:rotate(-2.5deg);border-radius:2px;border-left:1px dashed rgba(255,255,255,.42);border-right:1px dashed rgba(255,255,255,.42);
}
.sla-onboardtitle{margin:0 0 4px;font-family:var(--sl-hand);font-weight:400;font-size:20px;letter-spacing:.6px}
.sla-onboardbody{margin:0 0 12px;font-size:13px;line-height:1.7;color:var(--sl-ink-2);max-width:62ch}
.sla-onboardform{display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end}
.sla-root[data-size='compact'] .sla-onboardform{grid-template-columns:1fr}

/* ── 历史详情 ──────────────────────────────────────────────────────── */
.sla-detail{display:flex;flex-direction:column;gap:12px}
.sla-detailhead{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.sla-detailhead .grow{flex:1 1 auto;min-width:0}
.sla-pre{
	margin:0;padding:10px 12px;max-height:240px;overflow:auto;
	font-family:var(--sl-serif);font-size:13px;line-height:1.75;white-space:pre-wrap;word-break:break-word;
	background:var(--sl-paper-2);border:1.4px dashed var(--sl-line-soft);border-radius:var(--sl-r-sm);color:var(--sl-ink-2);
}

/* ── 加载骨架 / toast ──────────────────────────────────────────────── */
.sla-loading{
	display:flex;flex-direction:column;align-items:center;gap:14px;
	padding:70px 20px;text-align:center;color:var(--sl-ink-3);
}
.sla-loading .word{font-family:var(--sl-hand);font-size:16px;letter-spacing:.8px}

.sla-toast{
	position:fixed;left:50%;bottom:28px;z-index:80;transform:translateX(-50%) rotate(-.7deg);
	max-width:min(600px,86vw);padding:9px 20px;text-align:center;
	font-family:var(--sl-hand);font-size:14px;letter-spacing:.3px;line-height:1.5;
	color:var(--sl-ink);background:var(--sl-paper);
	border:2px solid var(--sl-line);border-radius:14px 5px 15px 6px / 6px 15px 5px 14px;
	box-shadow:var(--sl-shadow);
	animation:sla-toastin .18s ease;
}
.sla-toast.bad{color:var(--sl-bad);border-color:var(--sl-bad);background:var(--sl-bad-soft)}
@keyframes sla-toastin{from{opacity:0;transform:translateX(-50%) translateY(8px) rotate(-.7deg)}to{opacity:1;transform:translateX(-50%) rotate(-.7deg)}}

/* ── 侧栏入口图标 & 破图兜底 ───────────────────────────────────────── */
.sla-entry{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex:none}
.sla-entry svg{display:block;width:20px;height:20px}
.sla-fallbackmark{
	display:grid;place-items:center;flex:none;width:22px;height:22px;
	background:#c9523c;color:#fff8ec;border-radius:5px 7px 6px 8px;
	font-family:var(--sl-hand);font-size:10px;line-height:1;transform:rotate(-6deg);
}

/* ── 窄面板 / 动效克制 ─────────────────────────────────────────────── */
.sla-root[data-size='compact'] .sla-hero{padding:14px 16px 10px;gap:12px}
.sla-root[data-size='compact'] .sla-logo{height:44px;max-width:min(240px,58vw)}
.sla-root[data-size='compact'] .sla-tabbar{padding:0 16px 9px;gap:4px}
.sla-root[data-size='compact'] .sla-tab{padding:5px 12px;font-size:14px}
.sla-root[data-size='compact'] .sla-body{padding:14px 16px 56px}
.sla-root[data-size='compact'] .sla-card{padding:13px 14px 15px}
.sla-root[data-size='compact'] .sla-seal{display:none}

@media (prefers-reduced-motion: reduce){
	.sla-root *,.sla-root *::before,.sla-root *::after{
		animation-duration:.001ms!important;animation-iteration-count:1!important;
		transition-duration:.001ms!important;
	}
}
`

		/** 注入一次样式表；宿主热重载后旧标签会被清掉，所以用 data 标记认领 */
		function ensureCss() {
			if (typeof document === 'undefined') return
			try {
				const existed = document.querySelector('style[data-plugin-css="dsh-shiliu-wechat-assistant"]')
				if (existed) return
				const tag = document.createElement('style')
				tag.setAttribute('data-plugin-css', 'dsh-shiliu-wechat-assistant')
				tag.textContent = CSS
				document.head.appendChild(tag)
			} catch (err) {
				/* 样式注入失败不能拖垮面板，至少别崩 */
			}
		}
		// ════════════════════════════════════════════════════════════════════
		// 基础工具
		// ════════════════════════════════════════════════════════════════════
		const LS_DRAFT = 'shiliu.draft'
		const LS_PREVIEW = 'shiliu.preview'
		const LS_LANG = 'shiliu.lang'
		const LS_THEME = 'shiliu.themeMode'

		function readLocal(key) {
			try {
				return window.localStorage.getItem(key)
			} catch (err) {
				return null
			}
		}

		function writeLocal(key, value) {
			try {
				if (value == null) window.localStorage.removeItem(key)
				else window.localStorage.setItem(key, String(value))
			} catch (err) {
				/* 隐私模式 / 配额满：不影响使用 */
			}
		}

		/** 统一的 JSON 请求：网络错误、HTTP 错误、业务 ok:false 都变成带 reason 的 Error */
		async function api(path, options) {
			const init = Object.assign({ headers: { 'content-type': 'application/json' } }, options || {})
			if (init.body != null && typeof init.body !== 'string') init.body = JSON.stringify(init.body)
			let res
			try {
				res = await fetch(API + path, init)
			} catch (err) {
				const netErr = new Error(t('err.network'))
				netErr.reason = 'network'
				throw netErr
			}
			let payload = null
			try {
				payload = await res.json()
			} catch (err) {
				payload = null
			}
			if (!res.ok || !payload || payload.ok === false) {
				const boxed = payload && payload.error
				const message = (payload && payload.message) || (boxed && boxed.message) || 'HTTP ' + res.status
				let reason = (payload && payload.reason) || (boxed && boxed.code) || ''
				if (!reason) reason = res.status === 401 ? 'login-timeout' : 'server'
				const failErr = new Error(message)
				failErr.reason = reason
				failErr.status = res.status
				failErr.payload = payload
				throw failErr
			}
			return payload
		}

		/** 把错误整理成「一句话 + 下一步」；英文原文保留在 raw 里 */
		function friendlyError(err) {
			const reason = String((err && err.reason) || 'server')
			const message = String((err && err.message) || '')
			// Host 那边的话是中文写的：中文界面照抄它的原话（更具体），英文界面用我们自己的
			const zh = currentLang === 'zh'
			const pick = (key, fallback) => (zh && message ? message : t(key) || fallback || '')
			const out = { reason, raw: message, message: message || t('err.generic'), hint: '', login: false }
			if (reason === 'network') {
				out.message = t('err.network')
				out.hint = t('err.networkHint')
				return out
			}
			if (reason === 'login-timeout' || reason === 'not-logged-in' || reason === 'login' || (err && err.status === 401)) {
				out.raw = message
				out.message = pick('err.login')
				out.hint = t('err.loginHint')
				out.login = true
				return out
			}
			if (reason === 'busy') {
				out.message = pick('err.busy')
				out.hint = t('err.busyHint')
				return out
			}
			if (reason === 'extract-failed') {
				out.message = pick('err.extract')
				out.hint = t('err.extractHint')
				return out
			}
			if (reason === 'too-large') {
				out.message = pick('err.tooLarge')
				out.hint = t('err.tooLargeHint')
				return out
			}
			if (reason === 'empty') {
				out.message = t('compose.emptyWarn')
				out.hint = ''
				return out
			}
			if (/^HTTP \d+$/.test(message)) {
				out.message = t('err.server')
				out.hint = t('err.serverHint')
				return out
			}
			out.hint = t('err.genericHint')
			return out
		}


		/** 字数：去掉空白后计数（中英都说得通） */
		function countChars(text) {
			return String(text || '').replace(/\s+/g, '').length
		}

		/** 时间：历史列表 Host 已经给了 atText，这里只处理 lastAuth 这类 ISO */
		function formatWhen(value) {
			if (!value) return ''
			const date = new Date(value)
			if (Number.isNaN(date.getTime())) return String(value)
			try {
				return new Intl.DateTimeFormat(currentLang === 'zh' ? 'zh-CN' : 'en-US', {
					month: 'short',
					day: 'numeric',
					hour: '2-digit',
					minute: '2-digit',
				}).format(date)
			} catch (err) {
				return date.toLocaleString()
			}
		}

		/** 「三分钟前」这种相时说法：只在心里有数的地方用，超过一周就退回日期 */
		function formatAgo(value) {
			if (!value) return ''
			const date = new Date(value)
			if (Number.isNaN(date.getTime())) return String(value)
			const diff = Date.now() - date.getTime()
			if (!(diff >= 0)) return formatWhen(value)
			const min = Math.floor(diff / 60000)
			if (min < 1) return t('time.justNow')
			if (min < 60) return t('time.minAgo', { n: min })
			const hour = Math.floor(min / 60)
			if (hour < 24) return t('time.hourAgo', { n: hour })
			const day = Math.floor(hour / 24)
			if (day < 7) return t('time.dayAgo', { n: day })
			return formatWhen(value)
		}

		/** 一段 HTML 是不是「富文本」而不是纯文字里带了尖括号 */
		function looksLikeRichHtml(html) {
			return /<(p|div|section|article|h[1-6]|ul|ol|li|blockquote|table|img|figure|figcaption|strong|em|b|i|br|span)\b/i.test(String(html || ''))
		}

		function imageFilesFrom(list) {
			const out = []
			try {
				for (let i = 0; i < (list || []).length; i += 1) {
					const file = list[i]
					if (!file) continue
					const type = String(file.type || '')
					const name = String(file.name || '')
					if (/^image\//.test(type) || /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(name)) out.push(file)
				}
			} catch (err) {
				/* 忽略 */
			}
			return out
		}

		function readAsDataUrl(file) {
			return new Promise((resolve, reject) => {
				try {
					const reader = new FileReader()
					reader.onload = () => resolve(String(reader.result || ''))
					reader.onerror = () => reject(new Error('read-failed'))
					reader.readAsDataURL(file)
				} catch (err) {
					reject(err)
				}
			})
		}

		/** 复制：优先 clipboard API，不行就退回老办法 */
		async function copyToClipboard(text) {
			const body = String(text || '')
			try {
				if (navigator.clipboard && navigator.clipboard.writeText) {
					await navigator.clipboard.writeText(body)
					return true
				}
			} catch (err) {
				/* 继续走兜底 */
			}
			try {
				const area = document.createElement('textarea')
				area.value = body
				area.setAttribute('readonly', '')
				area.style.position = 'fixed'
				area.style.top = '-1000px'
				area.style.opacity = '0'
				document.body.appendChild(area)
				area.select()
				const ok = document.execCommand('copy')
				document.body.removeChild(area)
				return !!ok
			} catch (err) {
				return false
			}
		}

		/** 语言选择：优先本机手动选择，其次老用户存下的设置，最后跟宿主 / 浏览器 */
		function resolveLang(localChoice, settings, hostLang) {
			if (localChoice === 'zh' || localChoice === 'en') return localChoice
			const stored = normalizeLang(settings && settings.lang)
			if (settings && settings.onboarded && stored) return stored
			if (hostLang === 'zh' || hostLang === 'en') return hostLang
			return stored || guessLang()
		}

		function resolveThemeMode(stored) {
			if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
			return 'system'
		}

		// 面板里自备一份色板：GET /api/themes 只给 id/name/desc，卡片上的小圆点得自己配
		const THEME_SWATCH = {
			hand: ['#fffdf7', '#3b332a', '#e07a5f'],
			letter: ['#fffcf3', '#7d2e2e', '#b8624f'],
			clean: ['#ffffff', '#2b2b2b', '#3f6f8f'],
			ink: ['#fbfaf6', '#2c2c2c', '#9a968a'],
		}

		// 还没读到 Host 主题列表时的兜底（id 与 Host design.js 一致）
		const FALLBACK_THEMES = [
			{ id: 'hand', name: { zh: '手绘稿纸', en: 'Handdrawn paper' }, desc: { zh: '米白纸、墨线、橙红点缀', en: 'Cream paper, ink lines, warm orange' } },
			{ id: 'letter', name: { zh: '信笺', en: 'Letter' }, desc: { zh: '米黄信纸，适合写给人看', en: 'Cream stationery, made for writing to someone' } },
			{ id: 'clean', name: { zh: '清爽简洁', en: 'Clean' }, desc: { zh: '留白多、干净利落', en: 'Lots of air, nothing in the way' } },
			{ id: 'ink', name: { zh: '水墨', en: 'Ink wash' }, desc: { zh: '黑白灰，安静一点', en: 'Black, white and grey — quieter' } },
		]

		const TABS = [
			{ key: 'compose', labelKey: 'tab.compose' },
			{ key: 'templates', labelKey: 'tab.templates' },
			{ key: 'account', labelKey: 'tab.account' },
			{ key: 'history', labelKey: 'tab.history' },
		]

		const MAX_IMAGES = 20

		// ════════════════════════════════════════════════════════════════════
		// 图标（内联 SVG，不依赖字体/图片，深色侧栏也看得清）
		// ════════════════════════════════════════════════════════════════════
		function svgWrap(size, children, extra) {
			return h(
				'svg',
				Object.assign(
					{
						viewBox: '0 0 24 24',
						width: size,
						height: size,
						fill: 'none',
						stroke: 'currentColor',
						strokeWidth: 1.8,
						strokeLinecap: 'round',
						strokeLinejoin: 'round',
						'aria-hidden': 'true',
					},
					extra || {},
				),
				children,
			)
		}

		function IconPencil({ size = 16 }) {
			return svgWrap(size, [h('path', { key: 'a', d: 'M4.5 19.5l4.6-1.1L20 7.5l-3-3L6.1 15.4z' }), h('path', { key: 'b', d: 'M14.5 6.5l3 3' })])
		}

		function IconCheck({ size = 16 }) {
			return svgWrap(size, h('path', { d: 'M5 12.8l4.2 4.2L19 6.6' }))
		}

		function IconChevron({ size = 14 }) {
			return svgWrap(size, h('path', { d: 'M9 5.5l6.5 6.5L9 18.5' }))
		}

		function IconImage({ size = 15 }) {
			return svgWrap(size, [
				h('rect', { key: 'a', x: 3.2, y: 4.6, width: 17.6, height: 14.8, rx: 2.6 }),
				h('circle', { key: 'b', cx: 8.8, cy: 9.8, r: 1.5 }),
				h('path', { key: 'c', d: 'M4.2 16.8l4.6-4.2 3.4 3 3-2.6 4.6 4' }),
			])
		}

		function IconCopy({ size = 15 }) {
			return svgWrap(size, [
				h('rect', { key: 'a', x: 8.4, y: 8.4, width: 11.4, height: 11.4, rx: 2.4 }),
				h('path', { key: 'b', d: 'M5.6 15.4H4.9A1.7 1.7 0 013.2 13.7V4.9A1.7 1.7 0 014.9 3.2h8.8a1.7 1.7 0 011.7 1.7v.7' }),
			])
		}

		function IconExternal({ size = 15 }) {
			return svgWrap(size, [h('path', { key: 'a', d: 'M14 4.5h5.5V10' }), h('path', { key: 'b', d: 'M19.2 4.8L11 13' }), h('path', { key: 'c', d: 'M19.5 14.5v3.6a2 2 0 01-2 2H5.5a2 2 0 01-2-2V6.1a2 2 0 012-2h3.7' })])
		}

		function IconTrash({ size = 14 }) {
			return svgWrap(size, [
				h('path', { key: 'a', d: 'M4.5 6.5h15' }),
				h('path', { key: 'b', d: 'M9.5 6.5V4.8c0-.7.6-1.3 1.3-1.3h2.4c.7 0 1.3.6 1.3 1.3v1.7' }),
				h('path', { key: 'c', d: 'M6.6 6.5l.9 12.2c.05.9.8 1.6 1.7 1.6h5.6c.9 0 1.65-.7 1.7-1.6l.9-12.2' }),
			])
		}

		function IconRefresh({ size = 15 }) {
			return svgWrap(size, [h('path', { key: 'a', d: 'M19.5 12a7.5 7.5 0 11-2.4-5.5' }), h('path', { key: 'b', d: 'M19.8 4.4v4.4h-4.4' })])
		}

		function IconSun({ size = 15 }) {
			return svgWrap(size, [
				h('circle', { key: 'a', cx: 12, cy: 12, r: 4.1 }),
				h('path', { key: 'b', d: 'M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.4 5.4l1.4 1.4M17.2 17.2l1.4 1.4M18.6 5.4l-1.4 1.4M6.8 17.2l-1.4 1.4' }),
			])
		}

		function IconMoon({ size = 15 }) {
			return svgWrap(size, h('path', { d: 'M20 14.2A8.2 8.2 0 019.8 4a8.2 8.2 0 1010.2 10.2z' }))
		}

		function IconAuto({ size = 15 }) {
			return svgWrap(size, [h('circle', { key: 'a', cx: 12, cy: 12, r: 8.2 }), h('path', { key: 'b', d: 'M12 3.8v16.4', }), h('path', { key: 'c', d: 'M12 3.8a8.2 8.2 0 010 16.4z', fill: 'currentColor', stroke: 'none', opacity: 0.28 })])
		}

		function IconLink({ size = 15 }) {
			return svgWrap(size, [
				h('path', { key: 'a', d: 'M10.2 13.8a3.6 3.6 0 005.1 0l3-3a3.6 3.6 0 00-5.1-5.1l-1.4 1.4' }),
				h('path', { key: 'b', d: 'M13.8 10.2a3.6 3.6 0 00-5.1 0l-3 3a3.6 3.6 0 005.1 5.1l1.4-1.4' }),
			])
		}

		function IconAlert({ size = 16 }) {
			return svgWrap(size, [h('path', { key: 'a', d: 'M12 4.4l8 14.2H4z' }), h('path', { key: 'b', d: 'M12 9.6v4.2' }), h('circle', { key: 'c', cx: 12, cy: 16.6, r: 0.5, fill: 'currentColor' })])
		}

		/** 侧栏入口图标：一块暖白小纸片 + 墨色「十六」 + 橙红点（lead 定的定稿 SVG） */
		/**
		 * 侧栏图标：和「十六校审台」用同一套规则 —— 一张位图，尺寸由宿主给的 size 决定，
		 * 选中时全不透明、没选中时压暗一点；图形就是主 logo 左侧那一枚（稿纸、笔、红章）。
		 */
		function EntryIcon({ size = 20, active = false } = {}) {
			return h('img', {
				src: BASE + '/icon-36.png',
				width: size,
				height: size,
				alt: '',
				'aria-hidden': 'true',
				draggable: false,
				style: { display: 'block', opacity: active ? 1 : 0.72 },
			})
		}

		/** 品牌 logo：浅色 / 深色两张图；图没做出来时退回手绘印章，绝不出现破图 */
		function BrandLogo({ dark }) {
			const [broken, setBroken] = useState(false)
			useEffect(() => {
				setBroken(false)
			}, [dark])
			if (broken) {
				return h('span', { className: 'sla-fallbackmark', style: { width: 46, height: 46, fontSize: 17, borderRadius: '10px 14px 11px 15px' } }, t('app.seal'))
			}
			return h('img', {
				className: 'sla-logo',
				src: dark ? BASE + '/logo-dark.svg' : BASE + '/logo.svg',
				alt: t('app.title'),
				draggable: false,
				onError: () => setBroken(true),
			})
		}

		/** 页头：一枚小标签 + 手写大标题 + 一句人话，照沁园春那边的排法来 */
		function PageHead({ eyebrow, title, desc }) {
			return h(
				'div',
				{ className: 'sla-pagehead' },
				eyebrow ? h('span', { className: 'eyebrow' }, eyebrow) : null,
				h('h1', null, title),
				desc ? h('p', null, desc) : null,
			)
		}

		/** 一排小纸条，贴在稿纸边上，随手记下这一页的处境 */
		function Facts({ items }) {
			const list = (items || []).filter(Boolean)
			if (!list.length) return null
			return h(
				'div',
				{ className: 'sla-facts' },
				list.map((item, idx) =>
					h(
						'div',
						{ key: String(item.k || 'fact') + idx, className: 'sla-fact', title: item.v },
						h('span', { className: 'k' }, item.k),
						h('span', { className: 'v' }, item.v),
					),
				),
			)
		}

		// ════════════════════════════════════════════════════════════════════
		// 通用小零件
		// ════════════════════════════════════════════════════════════════════
		function Card({ title, sub, tools, children, foot, tape, tapeRight, flat, lift, className, id }) {
			const cls = ['sla-card', tape ? 'tape' : '', tapeRight ? 'tape-r' : '', flat ? 'flat' : '', lift ? 'lift' : '', className || ''].filter(Boolean).join(' ')
			return h(
				'section',
				{ className: cls, id: id || undefined },
				title || tools
					? h(
							'div',
							{ className: 'sla-cardhead' },
							title ? h('h2', { className: 'sla-cardtitle' }, title) : null,
							sub ? h('span', { className: 'sla-cardsub' }, sub) : null,
							tools ? h('div', { className: 'sla-previewtools' }, tools) : null,
					  )
					: null,
				h('div', { className: 'sla-cardbody' }, children),
				foot ? h('div', { className: 'sla-cardfoot' }, foot) : null,
			)
		}

		function Btn({ variant, size, busy, icon, children, className, disabled, onClick, title, type, ariaLabel, ariaPressed }) {
			const cls = ['sla-btn', variant || '', size || '', className || ''].filter(Boolean).join(' ')
			return h(
				'button',
				{
					type: type || 'button',
					className: cls,
					disabled: disabled || busy ? true : undefined,
					'aria-busy': busy ? '1' : undefined,
					'aria-label': ariaLabel || undefined,
					'aria-pressed': ariaPressed == null ? undefined : ariaPressed ? 'true' : 'false',
					title: title || undefined,
					onClick,
				},
				busy ? h('span', { className: 'sla-pencil', 'aria-hidden': 'true' }) : icon || null,
				children,
			)
		}

		function Sticker({ children, tone, className }) {
			return h('span', { className: ['sla-sticker', tone || '', className || ''].filter(Boolean).join(' ') }, children)
		}

		function Switch({ on, onChange, label }) {
			return h(
				'button',
				{
					type: 'button',
					className: 'sla-switch' + (on ? ' on' : ''),
					role: 'switch',
					'aria-checked': on ? 'true' : 'false',
					'aria-label': label,
					onClick: () => onChange(!on),
				},
				h('i', null),
			)
		}

		function Seg({ value, options, onChange, ariaLabel }) {
			return h(
				'div',
				{ className: 'sla-seg', role: 'group', 'aria-label': ariaLabel || undefined },
				options.map((opt) =>
					h(
						'button',
						{
							key: opt.value,
							type: 'button',
							className: value === opt.value ? 'on' : '',
							'aria-pressed': value === opt.value ? 'true' : 'false',
							onClick: () => onChange(opt.value),
						},
						opt.label,
					),
				),
			)
		}

		function Alert({ tone, title, children, actions, icon }) {
			return h(
				'div',
				{ className: 'sla-alert' + (tone ? ' ' + tone : ''), role: 'alert' },
				h('div', { className: 'sla-alerthead' }, icon || h(IconAlert), h('span', null, title)),
				children ? h('p', { className: 'sla-alertbody' }, children) : null,
				actions ? h('div', { className: 'sla-alertacts' }, actions) : null,
			)
		}

		function ProgressBox({ progress, fallbackLabel }) {
			const pct = Math.max(0, Math.min(100, Math.round(Number(progress && progress.percent) || 0)))
			const label = (progress && progress.label) || fallbackLabel || t('save.preparing')
			const trail = (progress && progress.trail) || []
			return h(
				'div',
				{ className: 'sla-progress', role: 'status', 'aria-live': 'polite' },
				h(
					'div',
					{ className: 'sla-progresshead' },
					h('span', { className: 'sla-pencil', 'aria-hidden': 'true' }),
					h('span', { className: 'title' }, t('save.progressTitle')),
					h('span', { className: 'pct' }, pct + '%'),
				),
				h('div', { className: 'sla-progresslabel' }, label),
				h('div', { className: 'sla-progressbar' }, h('i', { style: { width: pct + '%' } })),
				trail.length
					? h(
							'div',
							{ className: 'sla-progresstrail' },
							trail.slice(-6).map((item, idx) => h('span', { key: idx }, item.label || item.key || '')),
					  )
					: null,
			)
		}

		function Warnings({ list }) {
			const items = (list || []).filter((item) => item && item.message)
			if (!items.length) return null
			return h(
				'div',
				{ className: 'sla-warns' },
				h('div', { className: 'sla-kicker' }, t('preview.warnings')),
				items.map((item, idx) => h('div', { key: (item.code || 'warn') + idx, className: 'sla-warn' }, item.message)),
			)
		}

		function EmptySheet({ steps, action }) {
			return h(
				'div',
				{ className: 'sla-emptysheet' },
				h('div', { className: 'sla-emptyart', 'aria-hidden': 'true' }),
				h('h3', { className: 'sla-emptytitle' }, t('preview.emptyTitle')),
				h('p', { className: 'sla-emptybody' }, t('preview.emptyBody')),
				h('div', { className: 'sla-steps' }, [t('preview.emptyStep1'), t('preview.emptyStep2'), t('preview.emptyStep3')].map((text) => h('span', { key: text }, text))),
				action || null,
			)
		}

		function EmptyPage({ title, body, action }) {
			return h(
				'div',
				{ className: 'sla-empty' },
				h('div', { className: 'sla-emptyart', 'aria-hidden': 'true' }),
				h('h2', { className: 'sla-emptytitle' }, title),
				body ? h('p', { className: 'sla-emptybody' }, body) : null,
				action || null,
			)
		}

		/** 就地二次确认：删东西之前先问一句，不用 window.confirm */
		function Confirm({ text, yesLabel, noLabel, onYes, onNo, busy }) {
			return h(
				'div',
				{ className: 'sla-confirm', role: 'alertdialog' },
				h('span', null, text),
				h(
					'div',
					{ className: 'acts' },
					h(Btn, { variant: 'danger', size: 'sm', busy, onClick: onYes }, yesLabel || t('templates.delYes')),
					h(Btn, { variant: 'ghost', size: 'sm', onClick: onNo, disabled: busy }, noLabel || t('common.cancel')),
				),
			)
		}

		function Toast({ toast, onDone }) {
			useEffect(() => {
				if (!toast) return undefined
				const timer = setTimeout(onDone, toast.bad ? 8000 : 4200)
				return () => clearTimeout(timer)
			}, [toast, onDone])
			if (!toast) return null
			return h('div', { className: 'sla-toast' + (toast.bad ? ' bad' : ''), role: 'status' }, toast.text)
		}

		/** 预览纸：手机 375 / 宽屏 677，内容按 Host 给的 HTML 直接渲染 */
		function ArticleSheet({ html, device }) {
			return h(
				'div',
				{ className: 'sla-sheetwrap' },
				h('div', {
					className: 'sla-sheet ' + (device === 'phone' ? 'phone' : 'wide'),
					dangerouslySetInnerHTML: { __html: String(html || '') },
				}),
			)
		}

		/** 面板宽度测量：窄了就单列，避免在侧栏里挤成一条 */
		function useCompact(ref, threshold) {
			const [compact, setCompact] = useState(false)
			useEffect(() => {
				const el = ref.current
				const measure = () => {
					const width = el && el.clientWidth ? el.clientWidth : typeof window !== 'undefined' ? window.innerWidth : 1200
					setCompact(width < threshold)
				}
				measure()
				if (el && typeof ResizeObserver !== 'undefined') {
					const ro = new ResizeObserver(measure)
					ro.observe(el)
					return () => ro.disconnect()
				}
				window.addEventListener('resize', measure)
				return () => window.removeEventListener('resize', measure)
			}, [ref, threshold])
			return compact
		}
		// ════════════════════════════════════════════════════════════════════
		// 排版页：粘贴 →（可选）参考 → 选版式 → 生成预览 → 存草稿
		// ════════════════════════════════════════════════════════════════════
		const THEME_ORDER = ['hand', 'letter', 'clean', 'ink']

		function themeLabel(theme) {
			return pickLocalized(theme && theme.name, currentLang) || (theme && theme.id) || ''
		}

		function themeDesc(theme) {
			return pickLocalized(theme && theme.desc, currentLang) || ''
		}

		/** 富文本转纯文字（粘贴时 HTML 里没点真东西，就别往框里塞标签） */
		function stripHtml(html) {
			try {
				if (typeof DOMParser === 'undefined') throw new Error('no-dom')
				const doc = new DOMParser().parseFromString(String(html || ''), 'text/html')
				return doc && doc.body ? doc.body.textContent || '' : ''
			} catch (err) {
				return String(html || '').replace(/<[^>]*>/g, '')
			}
		}

		function ComposePage(props) {
			const { settings, themes, templates, seed, clearSeed, onToast, onSettings, onAccount, onDraftSaved, authChanged, compact, previewOpen, onPreviewOpen, backgroundProgress } = props

			// —— 内容 ——
			const [text, setText] = useState(() => readLocal(LS_DRAFT) || '')
			const areaRef = useRef(null)
			const [drag, setDrag] = useState(false)
			const [uploading, setUploading] = useState(0)

			// —— 参考与版式 ——
			const [refOpen, setRefOpen] = useState(false)
			const [referenceUrl, setReferenceUrl] = useState('')
			const [templateId, setTemplateId] = useState('')
			const [themeId, setThemeId] = useState(() => (settings && settings.defaultTheme) || 'hand')

			// —— 排版结果 ——
			const [busy, setBusy] = useState('')
			const [layoutError, setLayoutError] = useState(null)
			const [html, setHtml] = useState('')
			const [meta, setMeta] = useState(null)
			const [title, setTitle] = useState('')
			const [digest, setDigest] = useState('')
			const [warnings, setWarnings] = useState([])
			const [device, setDevice] = useState('phone')

			// —— 存草稿 ——
			const [savePhase, setSavePhase] = useState('idle') // idle | running | done | failed | login
			const [saveProgress, setSaveProgress] = useState(null)
			const [saveResult, setSaveResult] = useState(null)
			const [saveError, setSaveError] = useState(null)
			const pollRef = useRef(null)
			const tokenRef = useRef(0)
			const settledRef = useRef(true)
			const resumeRef = useRef(false)

			// —— 首次使用引导 ——
			const [onboardOpen, setOnboardOpen] = useState(false)
			const [onboardByline, setOnboardByline] = useState((settings && settings.byline) || '文：十六')
			const [onboardAuthor, setOnboardAuthor] = useState((settings && settings.author) || '十六')
			const [onboardSaving, setOnboardSaving] = useState(false)

			const themesById = useMemo(() => {
				const map = {}
				;(themes && themes.length ? themes : FALLBACK_THEMES).forEach((item) => {
					if (item && item.id) map[item.id] = item
				})
				return map
			}, [themes])

			const locked = !!templateId || !!String(referenceUrl || '').trim()
			const draftChars = countChars(text)
			const canSave = !!html && savePhase !== 'running'

			// 设置 / 版式列表变化时同步默认值（用户已经动过的不覆盖）
			const touchedThemeRef = useRef(false)
			useEffect(() => {
				if (!touchedThemeRef.current && settings && settings.defaultTheme) setThemeId(settings.defaultTheme)
			}, [settings])

			// 第一次用：展开欢迎卡
			useEffect(() => {
				if (settings && settings.onboarded === false) setOnboardOpen(true)
			}, [settings && settings.onboarded])

			// 草稿随手存一下（400ms 去抖），刷页面不丢
			useEffect(() => {
				const timer = setTimeout(() => {
					if (text) writeLocal(LS_DRAFT, text)
					else writeLocal(LS_DRAFT, '')
				}, 400)
				return () => clearTimeout(timer)
			}, [text])

			// 从别的页签带过来的「用这个版式排」「按这篇的版式再排一次」
			useEffect(() => {
				if (!seed) return
				if (seed.templateId) {
					setTemplateId(seed.templateId)
					touchedThemeRef.current = true
					if (seed.name) onToast(t('templates.usingNamed', { name: seed.name }))
					else onToast(t('templates.using'))
					if (seed.themeId) setThemeId(seed.themeId)
				}
				if (seed.content) {
					setText(seed.content)
					setHtml('')
					setMeta(null)
					setTitle(seed.title || '')
					setDigest('')
					setSavePhase('idle')
					setSaveResult(null)
					setSaveError(null)
					onToast(t('history.reseeded'))
				}
				if (typeof clearSeed === 'function') clearSeed()
				setTimeout(() => {
					const el = areaRef.current
					if (el && el.focus) el.focus()
				}, 60)
				// seed.nonce 变化才算新的一次
			}, [seed && seed.nonce])

			// 卸载时收掉轮询
			useEffect(() => {
				return () => {
					if (pollRef.current) clearInterval(pollRef.current)
				}
			}, [])

			// ── 小工具 ──────────────────────────────────────────────
			function stopPolling() {
				if (pollRef.current) {
					clearInterval(pollRef.current)
					pollRef.current = null
				}
			}

			function finishOk(result) {
				if (settledRef.current) return
				settledRef.current = true
				stopPolling()
				setSaveProgress(null)
				setSavePhase('done')
				setSaveResult(result || {})
				setSaveError(null)
				if (typeof onDraftSaved === 'function') onDraftSaved()
			}

			function finishFail(err) {
				if (settledRef.current) return
				settledRef.current = true
				stopPolling()
				const info = friendlyError(err)
				setSaveProgress(null)
				setSaveError(info)
				setSavePhase(info.login ? 'login' : 'failed')
			}

			function finishFromProgress(progress) {
				const result = (progress && progress.result) || {}
				if (result && result.ok) {
					finishOk(result)
					return
				}
				const err = new Error((progress && progress.error) || t('err.generic'))
				err.reason = (result && result.reason) || 'failed'
				finishFail(err)
			}

			function startPolling(token) {
				if (pollRef.current) clearInterval(pollRef.current)
				const tick = async () => {
					if (token !== tokenRef.current) return
					try {
						const data = await api('/progress')
						if (token !== tokenRef.current) return
						const progress = (data && data.progress) || {}
						setSaveProgress(progress)
						if (!progress.active && !settledRef.current && progress.result) finishFromProgress(progress)
					} catch (err) {
						/* 偶尔读不到进度不算失败，POST 才是最终结果 */
					}
				}
				tick()
				pollRef.current = setInterval(tick, 1200)
			}

			/** 在光标处插入片段；光标不在框里就接在末尾 */
			function insertSnippet(snippet) {
				const piece = String(snippet || '')
				if (!piece) return
				const el = areaRef.current
				const current = String(text || '')
				const focused = el && document.activeElement === el
				if (focused && typeof el.selectionStart === 'number' && el.selectionStart >= 0) {
					const start = el.selectionStart
					const end = el.selectionEnd
					const before = current.slice(0, start)
					const after = current.slice(end)
					const lead = before && !/\n\n$/.test(before) ? (/\n$/.test(before) ? '\n' : '\n\n') : ''
					const tail = after && !/^\n/.test(after) ? '\n\n' : ''
					const inserted = lead + piece + tail
					setText(before + inserted + after)
					const caret = start + inserted.length
					setTimeout(() => {
						try {
							el.focus()
							el.setSelectionRange(caret, caret)
						} catch (err) {
							/* 忽略 */
						}
					}, 0)
					return
				}
				const body = current.replace(/\s*$/, '')
				setText((body ? body + '\n\n' : '') + piece)
			}

			function pickFiles(files) {
				const list = imageFilesFrom(files)
				if (!list.length) {
					onToast(t('compose.notImage'), true)
					return
				}
				uploadImages(list)
			}

			async function uploadImages(list) {
				const batch = list.slice(0, MAX_IMAGES)
				setUploading((count) => count + batch.length)
				try {
					const images = []
					for (let i = 0; i < batch.length; i += 1) {
						const file = batch[i]
						// eslint-disable-next-line no-await-in-loop
						const data = await readAsDataUrl(file)
						images.push({ name: String(file.name || 'image-' + Date.now()), data })
					}
					const res = await api('/upload', { method: 'POST', body: { images } })
					const ok = (res.images || []).filter((item) => item && item.url)
					const bad = (res.images || []).filter((item) => item && item.error)
					if (ok.length) {
						insertSnippet(
							ok
								.map((item, idx) => '![' + (item.name || t('compose.altImage')) + '](' + item.url + ')')
								.join('\n\n'),
						)
						onToast(t(ok.length > 1 ? 'compose.uploadDoneMany' : 'compose.uploadDone', { n: ok.length }))
					}
					if (bad.length) onToast(t('compose.uploadSome', { n: bad.length }), true)
				} catch (err) {
					onToast(friendlyError(err).message, true)
				} finally {
					setUploading((count) => Math.max(0, count - batch.length))
				}
			}

			function onPaste(e) {
				const cd = e.clipboardData
				if (!cd) return
				// 1) 图片优先：截图 / 复制图片
				const files = imageFilesFrom(cd.files)
				let picked = files
				if (!picked.length && cd.items && cd.items.length) {
					picked = []
					for (let i = 0; i < cd.items.length; i += 1) {
						const item = cd.items[i]
						if (!item || item.kind !== 'file' || !/^image\//.test(String(item.type || ''))) continue
						try {
							const file = item.getAsFile()
							if (file) picked.push(file)
						} catch (err) {
							/* 忽略 */
						}
					}
				}
				if (picked.length) {
					e.preventDefault()
					uploadImages(picked)
					return
				}
				// 2) 富文本 / 纯文本
				const types = cd.types || []
				const hasHtml = Array.prototype.indexOf.call(types, 'text/html') >= 0
				const hasText = Array.prototype.indexOf.call(types, 'text/plain') >= 0
				if (!hasHtml && !hasText) return
				e.preventDefault()
				let value = ''
				if (hasHtml) {
					const raw = String(cd.getData('text/html') || '')
					value = looksLikeRichHtml(raw) ? raw : stripHtml(raw)
				}
				if (!value && hasText) value = String(cd.getData('text/plain') || '')
				insertSnippet(value.trim())
			}

			function onDrop(e) {
				e.preventDefault()
				setDrag(false)
				const dt = e.dataTransfer
				if (!dt) return
				const files = imageFilesFrom(dt.files)
				if (files.length) {
					uploadImages(files)
					return
				}
				let value = ''
				try {
					const raw = String(dt.getData('text/html') || '')
					if (looksLikeRichHtml(raw)) value = raw
					else value = String(dt.getData('text/plain') || '')
				} catch (err) {
					value = ''
				}
				if (value.trim()) insertSnippet(value.trim())
			}

			// ── 生成排版 ─────────────────────────────────────────────
			async function doLayout() {
				if (busy) return
				if (!String(text || '').trim()) {
					onToast(t('compose.emptyWarn'), true)
					if (areaRef.current && areaRef.current.focus) areaRef.current.focus()
					return
				}
				setBusy('layout')
				setLayoutError(null)
				try {
					const body = {
						content: text,
						format: 'auto',
						themeId: themeId || 'hand',
						byline: (settings && settings.byline) || '',
						showTitle: true,
						showByline: true,
					}
					if (templateId) body.templateId = templateId
					else if (String(referenceUrl || '').trim()) body.referenceUrl = String(referenceUrl).trim()
					const data = await api('/layout', { method: 'POST', body })
					setHtml(String(data.html || ''))
					setMeta(data)
					setTitle(String(data.title || ''))
					setDigest(String(data.digest || ''))
					setWarnings(Array.isArray(data.warnings) ? data.warnings : [])
					setSavePhase('idle')
					setSaveResult(null)
					setSaveError(null)
				} catch (err) {
					setLayoutError(friendlyError(err))
				} finally {
					setBusy('')
				}
			}

			// ── 存进草稿箱 ───────────────────────────────────────────
			function buildSaveBody() {
				const cover = meta && meta.cover ? (typeof meta.cover === 'string' ? meta.cover : meta.cover.url) : ''
				const body = {
					content: text,
					format: 'auto',
					themeId: themeId || 'hand',
					title: title || undefined,
					digest: digest || undefined,
					byline: (settings && settings.byline) || '',
					showTitle: true,
					showByline: true,
					author: (settings && settings.author) || '',
					albumTitle: (settings && settings.album) || '',
					original: !!(settings && settings.original),
					coverMode: (settings && settings.coverMode) || 'auto',
					waitSeconds: 180,
				}
				if (cover) body.coverUrl = cover
				if (templateId) body.templateId = templateId
				else if (String(referenceUrl || '').trim()) body.referenceUrl = String(referenceUrl).trim()
				return body
			}

			async function doSave() {
				if (!html) {
					onToast(t('preview.needLayout'), true)
					return
				}
				if (savePhase === 'running') return
				// 先确认没有别的草稿正在存（Host 会拒绝并发）
				try {
					const probe = await api('/progress')
					const running = probe && probe.progress
					if (running && running.active && !running.stale) {
						const info = { reason: 'busy', message: t('err.busy'), hint: t('err.busyHint'), login: false, raw: '' }
						setSaveError(info)
						setSavePhase('failed')
						return
					}
				} catch (err) {
					/* 读不到进度就照常试，Host 那边还有 busy 兜底 */
				}
				setSaveError(null)
				setSaveResult(null)
				setSavePhase('running')
				setSaveProgress(null)
				settledRef.current = false
				tokenRef.current += 1
				const token = tokenRef.current
				startPolling(token)
				try {
					// 注意：这个请求可能挂 1~3 分钟（等浏览器跑完），不要加超时
					const data = await api('/save', { method: 'POST', body: buildSaveBody() })
					if (token === tokenRef.current) finishOk(data)
				} catch (err) {
					if (token === tokenRef.current) finishFail(err)
				}
			}

			// ── 扫码登录 ─────────────────────────────────────────────
			async function doLogin() {
				if (busy) return
				setBusy('login')
				try {
					const data = await api('/login', { method: 'POST', body: { waitSeconds: 180 } })
					if (data && data.loggedIn) {
						onToast(t('account.loginOk'))
						if (typeof authChanged === 'function') authChanged(true)
						if (resumeRef.current) {
							resumeRef.current = false
							setBusy('')
							doSave()
							return
						}
					} else {
						onToast(t('account.loginStill'), true)
					}
				} catch (err) {
					onToast(friendlyError(err).message, true)
				} finally {
					setBusy('')
				}
			}

			function retryLoginThenSave() {
				resumeRef.current = true
				doLogin()
			}

			// ── 首次引导保存 ─────────────────────────────────────────
			async function saveOnboard() {
				setOnboardSaving(true)
				try {
					const patch = {
						byline: String(onboardByline || '').trim() || '文：十六',
						author: String(onboardAuthor || '').trim() || '十六',
						onboarded: true,
					}
					const data = await api('/settings', { method: 'POST', body: { patch } })
					if (typeof onSettings === 'function') onSettings(data.settings || Object.assign({}, settings, patch))
					setOnboardOpen(false)
					onToast(t('onboard.saved'))
				} catch (err) {
					onToast(friendlyError(err).message, true)
				} finally {
					setOnboardSaving(false)
				}
			}

			function pickTheme(id) {
				touchedThemeRef.current = true
				setThemeId(id)
			}

			function copyHtml() {
				copyToClipboard(html).then((ok) => {
					onToast(ok ? t('preview.copyOk') : t('preview.copyFail'), !ok)
				})
			}

			// ── 渲染 ────────────────────────────────────────────────
			const showOnboard = onboardOpen && settings && settings.onboarded === false
			const otherProgress = backgroundProgress && backgroundProgress.active && !otherProgressStale(backgroundProgress)
			const themeCards = THEME_ORDER.map((id) => themesById[id]).filter(Boolean)

			const composeColumn = h(
				'div',
				{ className: 'sla-col' },

				showOnboard
					? h(
							'section',
							{ className: 'sla-card sla-onboard tape' },
							h(
								'div',
								{ className: 'sla-cardhead' },
								h('h2', { className: 'sla-onboardtitle' }, t('onboard.title')),
								h(Sticker, { tone: 'accent' }, t('onboard.sticker')),
							),
							h(
								'div',
								{ className: 'sla-cardbody' },
								h('p', { className: 'sla-onboardbody' }, t('onboard.body')),
								h(
									'div',
									{ className: 'sla-onboardform' },
									h(
										'label',
										{ className: 'sla-field' },
										h('span', { className: 'sla-label' }, t('onboard.byline')),
										h('input', {
											className: 'sla-input',
											value: onboardByline,
											placeholder: t('onboard.bylinePh'),
											onChange: (e) => setOnboardByline(e.target.value),
										}),
									),
									h(
										'label',
										{ className: 'sla-field' },
										h('span', { className: 'sla-label' }, t('onboard.author')),
										h('input', {
											className: 'sla-input',
											value: onboardAuthor,
											placeholder: t('onboard.authorPh'),
											onChange: (e) => setOnboardAuthor(e.target.value),
										}),
									),
								),
							),
							h(
								'div',
								{ className: 'sla-cardfoot' },
								h(
									'div',
									{ className: 'sla-btnrow' },
									h(Btn, { variant: 'primary', busy: onboardSaving, onClick: saveOnboard }, onboardSaving ? t('onboard.saving') : t('onboard.save')),
									h(Btn, { variant: 'ghost', onClick: () => setOnboardOpen(false), disabled: onboardSaving }, t('onboard.later')),
								),
								h('span', { className: 'sla-hint' }, t('onboard.hint')),
							),
					  )
					: null,

				otherProgress
					? h(
							'div',
							{ className: 'sla-alert' },
							h('div', { className: 'sla-alerthead' }, h(IconRefresh), h('span', null, t('save.otherRunning'))),
							h('p', { className: 'sla-alertbody' }, t('save.otherRunningDesc')),
					  )
					: null,

				// 粘贴框
				h(
					Card,
					{
						title: t('compose.title'),
						sub: t('compose.sub'),
						tapeRight: true,
					},
					h(
						'div',
						{
							className: 'sla-paste' + (drag ? ' drag' : ''),
							onDragOver: (e) => {
								e.preventDefault()
								if (!drag) setDrag(true)
							},
							onDragLeave: (e) => {
								e.preventDefault()
								setDrag(false)
							},
							onDrop,
						},
						h('textarea', {
							ref: areaRef,
							className: 'sla-pastetext',
							value: text,
							placeholder: t('compose.ph'),
							spellCheck: false,
							onChange: (e) => setText(e.target.value),
							onPaste,
							'aria-label': t('compose.ph'),
						}),
						drag ? h('div', { className: 'sla-dropflag' }, t('compose.dropHere')) : null,
						uploading
							? h(
									'div',
									{ className: 'sla-loading' },
									h('span', { className: 'sla-pencil' }),
									h('span', null, t(uploading > 1 ? 'compose.uploadingMany' : 'compose.uploading', { n: uploading })),
							  )
							: null,
					),
					h(
						'div',
						{ className: 'sla-pastefoot' },
						h('span', { className: 'sla-count' }, t('compose.count', { n: draftChars })),
						h(
							'div',
							{ className: 'sla-btnrow' },
							h(
								'label',
								{ className: 'sla-btn ghost sm', role: 'button', tabIndex: 0 },
								h(IconImage),
								h('span', null, t('compose.addImage')),
								h('input', {
									type: 'file',
									accept: 'image/*',
									multiple: true,
									style: { display: 'none' },
									onChange: (e) => {
										const files = e.target.files
										if (files && files.length) pickFiles(files)
										e.target.value = ''
									},
								}),
							),
							text
								? h(
										Btn,
										{
											variant: 'ghost',
											size: 'sm',
											onClick: () => {
												setText('')
												writeLocal(LS_DRAFT, '')
												if (areaRef.current && areaRef.current.focus) areaRef.current.focus()
											},
										},
										t('compose.clear'),
								  )
								: null,
						),
					),
					h('span', { className: 'sla-hint' }, t('compose.pasteHint')),
				),

				// 参考文章（默认收起，一行小字）
				h(
					'section',
					{ className: 'sla-card flat' },
					h(
						'div',
						{ className: 'sla-cardbody', style: { paddingTop: 0, paddingBottom: 0 } },
						h(
							'div',
							{ className: 'sla-ref' + (refOpen ? ' is-open' : '') },
							h(
								'button',
								{
									type: 'button',
									className: 'sla-refhead',
									'aria-expanded': refOpen ? 'true' : 'false',
									onClick: () => setRefOpen((open) => !open),
								},
								spanOrText(t('compose.refHint')),
								h('span', { className: 'caret' }, h(IconChevron)),
							),
							refOpen || locked
								? h(
										'div',
										{ className: 'sla-refbody' },
										h(
											'div',
											{ className: 'sla-formrow' },
											h(
												'label',
												{ className: 'sla-field' },
												h('span', { className: 'sla-label' }, t('compose.refLabel')),
												h('input', {
													className: 'sla-input',
													type: 'url',
													value: referenceUrl,
													placeholder: t('compose.refPh'),
													onChange: (e) => {
														setReferenceUrl(e.target.value)
														if (e.target.value) setTemplateId('')
													},
												}),
												h('span', { className: 'sla-hint tight' }, t('compose.refTip')),
											),
										),
										templates && templates.length
											? h(
													'label',
													{ className: 'sla-field' },
													h('span', { className: 'sla-label' }, t('compose.tplLabel')),
													h(
														'select',
														{
															className: 'sla-select',
															value: templateId,
															onChange: (e) => {
																setTemplateId(e.target.value)
																if (e.target.value) setReferenceUrl('')
															},
														},
														h('option', { value: '' }, t('compose.tplNone')),
														templates.map((tpl) =>
															h(
																'option',
																{ key: tpl.id, value: tpl.id },
																tpl.name || tpl.sourceTitle || t('templates.untitled'),
															),
														),
													),
													h('span', { className: 'sla-hint tight' }, t('compose.tplTip')),
											  )
											: null,
										locked
											? h(
													'div',
													{ className: 'sla-sticker accent', style: { alignSelf: 'flex-start' } },
													t(templateId ? 'layout.modeTemplate' : 'layout.modeReference'),
											  )
											: null,
								  )
								: null,
						),
					),
				),

				// 版式选择
				h(
					Card,
					{
						title: t('layout.chooseTitle'),
						sub: locked ? t('layout.lockedSub') : t('layout.sub'),
						tools: locked ? h(Sticker, { tone: 'accent' }, t('layout.lockedSticker')) : null,
					},
					h(
						'div',
						{ className: 'sla-themes' },
						themeCards.map((theme) => {
							const on = theme.id === themeId
							const swatch = THEME_SWATCH[theme.id] || ['#fffdf7', '#3b332a', '#e07a5f']
							return h(
								'button',
								{
									key: theme.id,
									type: 'button',
									className: 'sla-theme' + (on ? ' on' : '') + (locked ? ' is-off' : ''),
									'aria-pressed': on ? 'true' : 'false',
									disabled: locked,
									onClick: () => pickTheme(theme.id),
								},
								h('span', { className: 'sla-swatches' }, swatch.map((color, idx) => h('i', { key: idx, className: 'sla-swatch', style: { background: color } }))),
								h('span', { className: 'sla-themename' }, themeLabel(theme)),
								h('span', { className: 'sla-themedesc' }, themeDesc(theme)),
								on ? h('span', { className: 'sla-themetick' }, h(IconCheck)) : null,
								locked ? h('span', { className: 'sla-themelock' }, t('layout.lockedBadge')) : null,
							)
						}),
					),
					h(
						'div',
						{ className: 'sla-cardfoot' },
						h(
							'div',
							{ className: 'sla-btnrow' },
							h(
								Btn,
								{ variant: 'primary', busy: busy === 'layout', onClick: doLayout, icon: busy === 'layout' ? null : h(IconPencil) },
								busy === 'layout' ? t('layout.busy') : t('layout.go'),
							),
							resetRefButton(locked, () => {
								setTemplateId('')
								setReferenceUrl('')
							}),
						),
						h('span', { className: 'sla-hint' }, t('layout.goHint')),
					),
				),

				layoutError
					? h(
							'section',
							{ className: 'sla-card', style: { borderColor: 'var(--sl-bad)' } },
							h(
								'div',
								{ className: 'sla-cardhead' },
								h('h2', { className: 'sla-cardtitle' }, t('layout.failTitle')),
							),
							h(
								'div',
								{ className: 'sla-cardbody' },
								h('p', { className: 'sla-hint strong' }, layoutError.message),
								layoutError.hint ? h('p', { className: 'sla-hint' }, layoutError.hint) : null,
								layoutError.raw && layoutError.raw !== layoutError.message
									? h('pre', { className: 'sla-pre' }, layoutError.raw)
									: null,
							),
							h(
								'div',
								{ className: 'sla-cardfoot' },
								h(
									'div',
									{ className: 'sla-btnrow' },
									h(Btn, { variant: 'primary', busy: busy === 'layout', onClick: doLayout }, t('common.retry')),
									h(Btn, { variant: 'ghost', onClick: () => setLayoutError(null) }, t('common.dismiss')),
								),
							),
					  )
					: null,
			)

			// ── 预览列 ──────────────────────────────────────────────
			const previewColumn = h(
				'div',
				{ className: 'sla-col sticky preview' },

				// 存好了：整块换成成功卡
				savePhase === 'done'
					? h(
							'section',
							{ className: 'sla-card sla-success tape' },
							h('div', { className: 'sla-successmark' }, h(IconCheck)),
							h('h2', { className: 'sla-successtitle' }, t('save.okTitle')),
							h('p', { className: 'sla-successbody' }, (saveResult && saveResult.title) || title || t('save.untitled')),
							h(
								'p',
								{ className: 'sla-hint' },
								[
									saveResult && saveResult.author ? t('save.savedAs', { name: saveResult.author }) : '',
									saveResult && saveResult.album ? t('save.savedAlbum', { album: saveResult.album }) : '',
								]
									.filter(Boolean)
									.join(' · '),
							),
							h(
								'div',
								{ className: 'sla-btnrow' },
								h(
									'a',
									{ className: 'sla-btn primary', href: MP_HOME, target: '_blank', rel: 'noreferrer' },
									h(IconExternal),
									t('save.goPublish'),
								),
								h(
									Btn,
									{
										variant: 'ghost',
										onClick: () => {
											setSavePhase('idle')
											setSaveResult(null)
										},
									},
									t('save.again'),
								),
							),
							h('span', { className: 'sla-hint tight' }, t('save.okHint')),
							saveResult && Array.isArray(saveResult.warnings) && saveResult.warnings.length
								? h(Warnings, { list: saveResult.warnings })
								: null,
					  )
					: html
					? h(
							'section',
							{ className: 'sla-card' },
							h(
								'div',
								{ className: 'sla-cardhead' },
								h('h2', { className: 'sla-cardtitle' }, t('preview.title')),
								h(
									'div',
									{ className: 'sla-previewtools' },
									h(Seg, {
										value: device,
										onChange: setDevice,
										ariaLabel: t('preview.size'),
										options: [
											{ value: 'phone', label: t('preview.phone') },
											{ value: 'wide', label: t('preview.wide') },
										],
									}),
									h(
										Btn,
										{ variant: 'ghost', size: 'sm', icon: h(IconCopy), onClick: copyHtml, title: t('preview.copyHint') },
										t('preview.copy'),
									),
									h(
										Btn,
										{ variant: 'ghost', size: 'sm', onClick: onPreviewOpen, title: t('preview.hideHint') },
										t('preview.hide'),
									),
								),
							),
							h(
								'div',
								{ className: 'sla-cardbody' },
								h(
									'div',
									{ className: 'sla-formrow' },
									h(
										'label',
										{ className: 'sla-field' },
										h('span', { className: 'sla-label' }, t('preview.headline')),
										h('input', {
											className: 'sla-input',
											value: title,
											placeholder: t('preview.headlinePh'),
											onChange: (e) => setTitle(e.target.value),
										}),
									),
									h(
										'label',
										{ className: 'sla-field' },
										h('span', { className: 'sla-label' }, t('preview.summary')),
										h('textarea', {
											className: 'sla-textarea',
											style: { minHeight: 54 },
											rows: 2,
											value: digest,
											placeholder: t('preview.summaryPh'),
											onChange: (e) => setDigest(e.target.value),
										}),
									),
								),
								meta && meta.themeName
									? h(
											'div',
											{ className: 'sla-chiprow' },
											h('span', { className: 'sla-chip on' }, pickLocalized(meta.themeName, currentLang)),
											meta.fallback ? h('span', { className: 'sla-chip' }, t('preview.fallbackChip')) : null,
											meta.shape && meta.shape.readingMinutes
												? h('span', { className: 'sla-chip' }, t('preview.reading', { n: meta.shape.readingMinutes }))
												: null,
									  )
									: null,
								h(Warnings, { list: warnings }),
								h(ArticleSheet, { html, device }),
							),
							h(
								'div',
								{ className: 'sla-cardfoot' },
								savePhase === 'running'
									? h(ProgressBox, { progress: saveProgress, fallbackLabel: t('save.preparing') })
									: null,
								savePhase === 'login'
									? h(
											Alert,
											{
												tone: 'login',
												title: t('save.loginTitle'),
												actions: h(
													'div',
													{ className: 'sla-btnrow' },
													h(Btn, { variant: 'primary', busy: busy === 'login', onClick: retryLoginThenSave }, busy === 'login' ? t('account.loggingIn') : t('save.loginOpen')),
													h(Btn, { variant: 'ghost', onClick: () => setSavePhase('failed') }, t('common.later')),
												),
											},
											t('save.loginBody'),
									  )
									: null,
								savePhase === 'failed' && saveError
									? h(
											Alert,
											{
												title: t('save.failTitle'),
												actions: h(
													'div',
													{ className: 'sla-btnrow' },
													h(Btn, { variant: 'primary', onClick: doSave }, t('common.retry')),
													h(Btn, { variant: 'ghost', onClick: () => setSavePhase('idle') }, t('common.dismiss')),
												),
											},
											h('span', null, saveError.message),
											saveError.hint ? h('span', { className: 'sla-hint' }, saveError.hint) : null,
											saveError.raw && saveError.raw !== saveError.message ? h('pre', { className: 'sla-pre' }, saveError.raw) : null,
									  )
									: null,
								h(
									'div',
									{ className: 'sla-btnrow' },
									h(
										Btn,
										{
											variant: 'primary',
											size: 'md',
											busy: savePhase === 'running',
											disabled: !canSave,
											onClick: doSave,
										},
										savePhase === 'running' ? t('save.busy') : t('save.go'),
									),
									h(Btn, { variant: 'ghost', size: 'md', icon: h(IconPencil), onClick: doLayout, busy: busy === 'layout' }, t('preview.remake')),
								),
								h('span', { className: 'sla-hint tight' }, savePhase === 'running' ? t('save.busyHint') : t('save.footHint')),
							),
					  )
					: h(
							'section',
							{ className: 'sla-card flat' },
							h(
								'div',
								{ className: 'sla-cardbody' },
								h(EmptySheet, null),
								h(
									'div',
									{ className: 'sla-btnrow' },
									h(Btn, { variant: 'primary', busy: busy === 'layout', onClick: doLayout, icon: h(IconPencil) }, busy === 'layout' ? t('layout.busy') : t('layout.go')),
									compact ? null : h('span', { className: 'sla-hint tight' }, t('layout.goHint')),
								),
							),
					  ),
			)

			const themeHit = (themes || []).find((item) => item && item.id === themeId)
			const currentThemeLabel = themeHit
				? themeHit.name
					? typeof themeHit.name === 'string'
						? themeHit.name
						: themeHit.name.zh || themeHit.name.en || themeHit.id
					: themeHit.id
				: themeId || t('facts.unset')

			return h(
				'div',
				{ className: 'sla-page' },
				h(PageHead, { eyebrow: t('head.composeEyebrow'), title: t('head.composeTitle'), desc: t('head.composeDesc') }),
				h(Facts, {
					items: [
						{ k: t('facts.theme'), v: currentThemeLabel },
						{ k: t('facts.versions'), v: templates.length ? String(templates.length) : t('facts.none') },
						{ k: t('facts.chars'), v: String(String(text || '').length) },
						{ k: t('facts.byline'), v: (settings && settings.byline) || t('facts.unset') },
					],
				}),
				h(
					'div',
					{ className: 'sla-grid' + (compact ? ' one' : '') + (previewOpen ? '' : ' preview-off') },
					previewOpen ? previewColumn : null,
					composeColumn,
				),
			)
		}

		/** 小助手：把文字包成 span（避免 h() 直接放字符串的分支写乱） */
		function spanOrText(text) {
			return h('span', null, text)
		}

		/** 参考锁定后给一个「改回自动设计」的小按钮 */
		function resetRefButton(locked, onClick) {
			if (!locked) return null
			return h(Btn, { variant: 'ghost', size: 'sm', icon: h(IconRefresh), onClick }, t('layout.resetRef'))
		}

		function otherProgressStale(progress) {
			return !!(progress && progress.stale)
		}
		// ════════════════════════════════════════════════════════════════════
		// 版式页：从「好看的文章」学版式，列表 / 新增 / 删除
		// ════════════════════════════════════════════════════════════════════
		function TemplatesPage(props) {
			const { templates, onRefresh, onUse, onToast, compact } = props
			const [url, setUrl] = useState('')
			const [name, setName] = useState('')
			const [adding, setAdding] = useState(false)
			const [addError, setAddError] = useState(null)
			const [confirmId, setConfirmId] = useState('')
			const [deleting, setDeleting] = useState('')
			const urlRef = useRef(null)
			const list = Array.isArray(templates) ? templates : []

			async function doAdd() {
				if (adding) return
				const target = String(url || '').trim()
				if (!target) {
					onToast(t('templates.needUrl'), true)
					if (urlRef.current && urlRef.current.focus) urlRef.current.focus()
					return
				}
				setAdding(true)
				setAddError(null)
				try {
					const body = { url: target }
					const shown = String(name || '').trim()
					if (shown) body.name = shown
					const data = await api('/reference', { method: 'POST', body })
					onToast(t('templates.added', { name: (data && data.name) || shown || t('templates.untitled') }))
					setUrl('')
					setName('')
					if (typeof onRefresh === 'function') await onRefresh()
				} catch (err) {
					setAddError(friendlyError(err))
				} finally {
					setAdding(false)
				}
			}

			async function doDelete(id) {
				if (!id || deleting) return
				setDeleting(id)
				try {
					await api('/templates/delete', { method: 'POST', body: { id } })
					onToast(t('templates.deleted'))
					setConfirmId('')
					if (typeof onRefresh === 'function') await onRefresh()
				} catch (err) {
					const info = friendlyError(err)
					onToast(info.message, true)
				} finally {
					setDeleting('')
				}
			}

			const addCard = h(
				Card,
				{
					title: t('templates.addTitle'),
					sub: t('templates.addSub'),
					tape: true,
				},
				h(
					'div',
					{ className: 'sla-formrow' },
					h(
						'label',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('templates.urlLabel')),
						h('input', {
							ref: urlRef,
							className: 'sla-input',
							type: 'url',
							value: url,
							placeholder: t('templates.urlPh'),
							onChange: (e) => setUrl(e.target.value),
							onKeyDown: (e) => {
								if (e.key === 'Enter') doAdd()
							},
						}),
						h('span', { className: 'sla-hint tight' }, t('templates.urlHint')),
					),
					h(
						'label',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('templates.nameLabel')),
						h('input', {
							className: 'sla-input',
							value: name,
							maxLength: 24,
							placeholder: t('templates.namePh'),
							onChange: (e) => setName(e.target.value),
							onKeyDown: (e) => {
								if (e.key === 'Enter') doAdd()
							},
						}),
						h('span', { className: 'sla-hint tight' }, t('templates.nameHint')),
					),
				),
				addError
					? h(
							Alert,
							{
								title: t('templates.addFail'),
								actions: h(
									'div',
									{ className: 'sla-btnrow' },
									h(Btn, { variant: 'primary', busy: adding, onClick: doAdd }, t('common.retry')),
									h(Btn, { variant: 'ghost', onClick: () => setAddError(null) }, t('common.dismiss')),
								),
							},
							addError.message,
							addError.hint ? h('span', { className: 'sla-hint' }, addError.hint) : null,
					  )
					: null,
				h('span', { className: 'sla-hint' }, t('templates.addHint')),
				h(
					'div',
					{ className: 'sla-cardfoot' },
					h(
						'div',
						{ className: 'sla-btnrow' },
						h(Btn, { variant: 'primary', busy: adding, icon: adding ? null : h(IconLink), onClick: doAdd }, adding ? t('templates.adding') : t('templates.addGo')),
					),
				),
			)

			const listCard = h(
				Card,
				{
					title: t('templates.listTitle'),
					sub: list.length ? t('templates.listSub', { n: list.length }) : '',
				},
				list.length
					? h(
							'div',
							{ className: 'sla-list' },
							list.map((tpl) => {
								const isConfirm = confirmId === tpl.id
								const isCard = tpl.kind === 'card'
								const metaBits = isCard
									? [t('templates.kindCard'), t('templates.cardsN', { n: tpl.cards || 0 }), t('templates.blocksN', { n: tpl.blocks || 0 })]
									: [t('templates.kindStyle'), t('templates.blocksN', { n: tpl.blocks || 0 })]
								if (tpl.createdAt) metaBits.push(formatWhen(tpl.createdAt))
								return h(
									'div',
									{ key: tpl.id, className: 'sla-item' },
									h(
										'div',
										{ className: 'sla-itemmain' },
										h('span', { className: 'sla-itemtitle' }, tpl.name || tpl.sourceTitle || t('templates.untitled')),
										h('span', { className: 'sla-itemmeta' }, metaBits.filter(Boolean).join(' · ')),
										tpl.sourceUrl
											? h(
													'a',
													{
														className: 'sla-itemmeta',
														href: tpl.sourceUrl,
														target: '_blank',
														rel: 'noreferrer',
														style: { textDecoration: 'underline' },
													},
													t('templates.sourceLink'),
											  )
											: null,
									),
									isConfirm
										? h(Confirm, {
												text: t('templates.delAsk', { name: tpl.name || t('templates.untitled') }),
												busy: deleting === tpl.id,
												onYes: () => doDelete(tpl.id),
												onNo: () => setConfirmId(''),
										  })
										: h(
												'div',
												{ className: 'sla-itemacts' },
												h(
													Btn,
													{
														variant: 'primary',
														size: 'sm',
														icon: h(IconPencil),
														onClick: () => {
															if (typeof onUse === 'function') onUse(tpl)
														},
													},
													t('templates.use'),
												),
												h(
													Btn,
													{ variant: 'ghost', size: 'sm', icon: h(IconTrash), onClick: () => setConfirmId(tpl.id) },
													t('templates.del'),
												),
										  ),
								)
							}),
					  )
					: h(EmptyPage, {
							title: t('templates.emptyTitle'),
							body: t('templates.emptyBody'),
							action: h(
								'div',
								{ className: 'sla-btnrow', style: { justifyContent: 'center' } },
								h(
									Btn,
									{
										variant: 'primary',
										icon: h(IconLink),
										onClick: () => {
											if (urlRef.current && urlRef.current.focus) urlRef.current.focus()
										},
									},
									t('templates.emptyCta'),
								),
						  ),
					  }),
			)

			return h(
				'div',
				{ className: 'sla-page' },
				h(PageHead, { eyebrow: t('head.templatesEyebrow'), title: t('head.templatesTitle'), desc: t('head.templatesDesc') }),
				h(Facts, { items: [{ k: t('facts.versions'), v: templates.length ? String(templates.length) : t('facts.none') }] }),
				h('div', { className: 'sla-stack' }, addCard, listCard),
			)
		}

		// ════════════════════════════════════════════════════════════════════
		// 账号页：登录状态、存草稿默认值、显示与语言
		// ════════════════════════════════════════════════════════════════════
		function AccountPage(props) {
			const { settings, onSettings, status, onRefreshStatus, onToast, themes, themeMode, onThemeMode, lang, onLang } = props
			const [form, setForm] = useState(() => pickAccountForm(settings))
			const [dirty, setDirty] = useState(false)
			const [saving, setSaving] = useState(false)
			const [loginBusy, setLoginBusy] = useState(false)
			const [loginChecking, setLoginChecking] = useState(false)
			const [albums, setAlbums] = useState([])
			const [albumsBusy, setAlbumsBusy] = useState(false)
			const [albumsError, setAlbumsError] = useState('')

			// 宿主那边设置变了（比如首次引导保存过），表单跟着刷新
			useEffect(() => {
				setForm(pickAccountForm(settings))
				setDirty(false)
			}, [settings])

			function patchForm(patch) {
				setForm((prev) => Object.assign({}, prev, patch))
				setDirty(true)
			}

			async function save() {
				if (saving) return
				setSaving(true)
				try {
					const patch = {
						byline: String(form.byline || '').trim(),
						author: String(form.author || '').trim().slice(0, 8),
						album: String(form.album || '').trim(),
						original: !!form.original,
						defaultTheme: form.defaultTheme || 'hand',
						coverMode: form.coverMode || 'auto',
					}
					const data = await api('/settings', { method: 'POST', body: { patch } })
					if (typeof onSettings === 'function') onSettings(data.settings || Object.assign({}, settings, patch))
					setDirty(false)
					onToast(t('account.saved'))
				} catch (err) {
					onToast(friendlyError(err).message, true)
				} finally {
					setSaving(false)
				}
			}

			async function doLogin() {
				if (loginBusy) return
				setLoginBusy(true)
				try {
					const data = await api('/login', { method: 'POST', body: { waitSeconds: 180 } })
					if (data && data.loggedIn) {
						onToast(t('account.loginOk'))
						if (typeof onRefreshStatus === 'function') onRefreshStatus()
					} else {
						onToast(t('account.loginStill'), true)
					}
				} catch (err) {
					const info = friendlyError(err)
					onToast(info.message, true)
				} finally {
					setLoginBusy(false)
				}
			}

			// 真检查登录态只能靠 POST /login：GET 只回本机缓存，扫没扫码它看不出来
			async function checkLogin() {
				if (loginChecking) return
				setLoginChecking(true)
				try {
					const data = await api('/login', { method: 'POST', body: { waitSeconds: 180 } })
					if (data && data.loggedIn) onToast(t('account.loginOk'))
					else onToast(t('account.loginStill'), true)
					if (typeof onRefreshStatus === 'function') onRefreshStatus()
				} catch (err) {
					onToast(friendlyError(err).message, true)
				} finally {
					setLoginChecking(false)
				}
			}

			async function loadAlbums() {
				if (albumsBusy) return
				setAlbumsBusy(true)
				setAlbumsError('')
				try {
					const data = await api('/albums')
					const items = (data && data.albums) || []
					setAlbums(items)
					if (!items.length) setAlbumsError(t('account.albumsEmpty'))
				} catch (err) {
					const info = friendlyError(err)
					setAlbumsError(info.message)
				} finally {
					setAlbumsBusy(false)
				}
			}

			const loggedIn = !!(status && status.loggedIn)
			const lastAuth = settings && settings.lastAuth
			const themeList = (themes && themes.length ? themes : FALLBACK_THEMES).filter((item) => item && item.id)

			const loginCard = h(
				Card,
				{ title: t('account.loginTitle'), sub: t('account.loginSub') },
				h(
					'div',
					{ className: 'sla-switchrow' },
					h('span', { className: 'sla-dot ' + (loggedIn ? 'on' : 'off') }),
					h('span', { className: 'sla-hint strong' }, loggedIn ? t('account.loggedIn') : t('account.loggedOut')),
					lastAuth && lastAuth.at ? h('span', { className: 'sla-hint tight' }, t('account.lastAt', { when: formatAgo(lastAuth.at) })) : null,
				),
				h('p', { className: 'sla-hint' }, loggedIn ? t('account.loginOkHint') : t('account.loginHint')),
				loginChecking ? h('p', { className: 'sla-hint tight' }, t('account.loginPopup')) : null,
				h(
					'div',
					{ className: 'sla-cardfoot' },
					h(
						'div',
						{ className: 'sla-btnrow' },
						h(Btn, { variant: 'primary', busy: loginBusy, onClick: doLogin }, loginBusy ? t('account.loggingIn') : t('account.loginGo')),
						h(Btn, { variant: 'ghost', busy: loginChecking, icon: loginChecking ? null : h(IconRefresh), onClick: checkLogin }, t('account.loginCheck')),
					),
					h('span', { className: 'sla-hint tight' }, t('account.loginPopup')),
				),
			)

			const prefsCard = h(
				Card,
				{ title: t('account.prefsTitle'), sub: t('account.prefsSub'), tapeRight: true },
				h(
					'div',
					{ className: 'sla-formrow' },
					h(
						'label',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('account.byline')),
						h('input', {
							className: 'sla-input',
							value: form.byline,
							maxLength: 24,
							placeholder: t('account.bylinePh'),
							onChange: (e) => patchForm({ byline: e.target.value }),
						}),
						h('span', { className: 'sla-hint tight' }, t('account.bylineHint')),
					),
					h(
						'label',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('account.author')),
						h('input', {
							className: 'sla-input',
							value: form.author,
							maxLength: 8,
							placeholder: t('account.authorPh'),
							onChange: (e) => patchForm({ author: e.target.value }),
						}),
						h('span', { className: 'sla-hint tight' }, t('account.authorHint')),
					),
				),
				h(
					'div',
					{ className: 'sla-formrow' },
					h(
						'label',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('account.album')),
						albums.length
							? h(
									'select',
									{
										className: 'sla-select',
										value: form.album,
										onChange: (e) => patchForm({ album: e.target.value }),
									},
									h('option', { value: '' }, t('account.albumNone')),
									albums.map((album) => h('option', { key: (album.id || '') + album.title, value: album.title }, album.title)),
							  )
							: h('input', {
									className: 'sla-input',
									value: form.album,
									placeholder: t('account.albumPh'),
									onChange: (e) => patchForm({ album: e.target.value }),
							  }),
						h('span', { className: 'sla-hint tight' }, albumsError || t('account.albumHint')),
					),
					h(
						'label',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('account.defaultTheme')),
						h(
							'select',
							{
								className: 'sla-select',
								value: form.defaultTheme,
								onChange: (e) => patchForm({ defaultTheme: e.target.value }),
							},
							themeList.map((theme) => h('option', { key: theme.id, value: theme.id }, themeLabel(theme))),
						),
						h('span', { className: 'sla-hint tight' }, t('account.defaultThemeHint')),
					),
				),
				h(
					'div',
					{ className: 'sla-switchrow' },
					h(
						'div',
						null,
						h('div', { className: 'sla-label' }, t('account.original')),
						h('div', { className: 'sla-hint tight' }, t('account.originalHint')),
					),
					h(Switch, {
						on: !!form.original,
						label: t('account.original'),
						onChange: (next) => patchForm({ original: next }),
					}),
				),
				h(
					'div',
					{ className: 'sla-field' },
					h('span', { className: 'sla-label' }, t('account.coverMode')),
					h(Seg, {
						value: form.coverMode || 'auto',
						onChange: (next) => patchForm({ coverMode: next }),
						ariaLabel: t('account.coverMode'),
						options: [
							{ value: 'auto', label: t('account.coverAuto') },
							{ value: 'none', label: t('account.coverNone') },
						],
					}),
					h('span', { className: 'sla-hint tight' }, t('account.coverHint')),
				),
				h(
					'div',
					{ className: 'sla-cardfoot' },
					h(
						'div',
						{ className: 'sla-btnrow' },
						h(Btn, { variant: 'primary', busy: saving, onClick: save, disabled: saving }, saving ? t('account.saving') : t('account.save')),
						h(Btn, { variant: 'ghost', size: 'sm', busy: albumsBusy, onClick: loadAlbums }, albumsBusy ? t('account.albumsLoading') : t('account.albumsLoad')),
						dirty ? h(Sticker, { tone: 'accent' }, t('account.unsaved')) : null,
					),
					h('span', { className: 'sla-hint tight' }, t('account.saveHint')),
				),
			)

			const viewCard = h(
				Card,
				{ title: t('account.viewTitle'), sub: t('account.viewSub'), flat: true },
				h(
					'div',
					{ className: 'sla-formrow' },
					h(
						'div',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('account.themeMode')),
						h(Seg, {
							value: themeMode || 'system',
							onChange: onThemeMode,
							ariaLabel: t('account.themeMode'),
							options: [
								{ value: 'system', label: t('account.themeSystem') },
								{ value: 'light', label: t('account.themeLight') },
								{ value: 'dark', label: t('account.themeDark') },
							],
						}),
						h('span', { className: 'sla-hint tight' }, t('account.themeHint')),
					),
					h(
						'div',
						{ className: 'sla-field' },
						h('span', { className: 'sla-label' }, t('account.lang')),
						h(Seg, {
							value: lang === 'en' ? 'en' : 'zh',
							onChange: onLang,
							ariaLabel: t('account.lang'),
							options: [
								{ value: 'zh', label: t('account.langZh') },
								{ value: 'en', label: t('account.langEn') },
							],
						}),
						h('span', { className: 'sla-hint tight' }, t('account.langHint')),
					),
				),
			)

			return h(
				'div',
				{ className: 'sla-page' },
				h(PageHead, { eyebrow: t('head.accountEyebrow'), title: t('head.accountTitle'), desc: t('head.accountDesc') }),
				h('div', { className: 'sla-stack' }, loginCard, prefsCard, viewCard),
			)
		}

		function pickAccountForm(settings) {
			const src = settings || {}
			return {
				byline: src.byline == null ? '文：十六' : String(src.byline),
				author: src.author == null ? '十六' : String(src.author),
				album: src.album == null ? '' : String(src.album),
				original: src.original !== false,
				defaultTheme: src.defaultTheme || 'hand',
				coverMode: src.coverMode || 'auto',
			}
		}

		// ════════════════════════════════════════════════════════════════════
		// 历史页：存过什么、点开看、删掉
		// ════════════════════════════════════════════════════════════════════
		function HistoryPage(props) {
			const { onToast, onReuse, reloadKey, compact } = props
			const [state, setState] = useState({ loading: true, error: null, list: [] })
			const [openId, setOpenId] = useState('')
			const [detail, setDetail] = useState(null)
			const [detailBusy, setDetailBusy] = useState(false)
			const [confirmId, setConfirmId] = useState('')
			const [deleting, setDeleting] = useState('')

			const load = useCallback(
				async (silent) => {
					setState((prev) => ({ loading: !silent && !prev.list.length, error: null, list: prev.list }))
					try {
						const data = await api('/history')
						const list = (data && data.history) || []
						setState({ loading: false, error: null, list })
						return list
					} catch (err) {
						const info = friendlyError(err)
						setState((prev) => ({ loading: false, error: info, list: prev.list }))
						return []
					}
				},
				[],
			)

			useEffect(() => {
				load(false)
			}, [load, reloadKey])

			async function openItem(id) {
				if (openId === id) {
					setOpenId('')
					setDetail(null)
					return
				}
				setOpenId(id)
				setDetail(null)
				setDetailBusy(true)
				try {
					const data = await api('/history/item?id=' + encodeURIComponent(id))
					setDetail((data && data.item) || null)
				} catch (err) {
					const info = friendlyError(err)
					onToast(info.message, true)
					setOpenId('')
				} finally {
					setDetailBusy(false)
				}
			}

			async function doDelete(id) {
				if (!id || deleting) return
				setDeleting(id)
				try {
					await api('/history/delete', { method: 'POST', body: { id } })
					onToast(t('history.deleted'))
					setConfirmId('')
					if (openId === id) {
						setOpenId('')
						setDetail(null)
					}
					await load(true)
				} catch (err) {
					onToast(friendlyError(err).message, true)
				} finally {
					setDeleting('')
				}
			}

			function copyDetail() {
				if (!detail) return
				copyToClipboard(detail.html || detail.text || '').then((ok) => onToast(ok ? t('preview.copyOk') : t('preview.copyFail'), !ok))
			}

			async function refreshList() {
				await load(true)
			}

			const items = state.list || []

			return h(
				'div',
				{ className: 'sla-page' },
				h(PageHead, { eyebrow: t('head.historyEyebrow'), title: t('head.historyTitle'), desc: t('head.historyDesc') }),
				h(Facts, { items: [{ k: t('facts.history'), v: items.length ? String(items.length) : t('facts.none') }] }),
				h(
					'div',
					{ className: 'sla-stack' },
					h(
						Card,
						{
							title: t('history.title'),
							sub: items.length ? t('history.sub', { n: items.length }) : '',
							tools: h(
								Btn,
								{ variant: 'ghost', size: 'sm', icon: h(IconRefresh), onClick: refreshList },
								t('history.refresh'),
							),
						},
						state.loading
							? h(
									'div',
									{ className: 'sla-loading' },
									h('span', { className: 'sla-pencil' }),
									h('span', null, t('history.loading')),
							  )
							: state.error
							? h(
									Alert,
									{
										title: t('history.failTitle'),
										actions: h(
											'div',
											{ className: 'sla-btnrow' },
											h(Btn, { variant: 'primary', onClick: refreshList }, t('common.retry')),
										),
									},
									state.error.message,
									state.error.hint ? h('span', { className: 'sla-hint' }, state.error.hint) : null,
							  )
							: items.length
							? h(
									'div',
									{ className: 'sla-list' },
									items.map((item) => {
										const opened = openId === item.id
										const isConfirm = confirmId === item.id
										const timeText = item.atText || formatWhen(item.at)
										const metaBits = [timeText, item.author, item.album].filter(Boolean)
										return h(
											'div',
											{ key: item.id, className: 'sla-item' + (opened ? ' open' : '') },
											h(
												'div',
												{ className: 'sla-itemmain' },
												h('span', { className: 'sla-itemtitle' }, item.title || t('history.untitled')),
												h(
													'span',
													{ className: 'sla-itemmeta' },
													h('span', { className: 'sla-badge ' + (item.ok === false ? 'fail' : 'ok') }, item.ok === false ? t('history.failed') : t('history.saved')),
													' ',
													metaBits.join(' · '),
												),
												item.ok === false && (item.message || item.reason)
													? h('span', { className: 'sla-itemmeta', style: { color: 'var(--sl-bad)' } }, item.message || item.reason)
													: null,
											),
											isConfirm
												? h(Confirm, {
														text: t('history.delAsk'),
														busy: deleting === item.id,
														onYes: () => doDelete(item.id),
														onNo: () => setConfirmId(''),
												  })
												: h(
														'div',
														{ className: 'sla-itemacts' },
														h(
															Btn,
															{ variant: 'ghost', size: 'sm', icon: h(opened ? IconChevron : IconExternal), onClick: () => openItem(item.id) },
															opened ? t('history.close') : t('history.open'),
														),
														h(
															Btn,
															{
																variant: 'ghost',
																size: 'sm',
																icon: h(IconPencil),
																onClick: () => {
																	if (typeof onReuse === 'function') onReuse(item)
																},
															},
															t('history.reuse'),
														),
														h(
															Btn,
															{ variant: 'ghost', size: 'sm', icon: h(IconTrash), onClick: () => setConfirmId(item.id) },
															t('history.del'),
														),
												  ),
											opened
												? h(
														'div',
														{ className: 'sla-detail' },
														detailBusy
															? h(
																	'div',
																	{ className: 'sla-loading' },
																	h('span', { className: 'sla-pencil' }),
																	h('span', null, t('history.opening')),
															  )
															: detail
															? h(
																	'div',
																	{ className: 'sla-detailhead' },
																	h(
																		'div',
																		{ className: 'sla-btnrow' },
																		detail.html
																			? h(Btn, { variant: 'ghost', size: 'sm', icon: h(IconCopy), onClick: copyDetail }, t('preview.copy'))
																			: null,
																		detail.appmsgid
																			? h('span', { className: 'sla-hint tight' }, t('history.appmsgid', { id: detail.appmsgid }))
																			: null,
																		detail.templateName ? h('span', { className: 'sla-hint tight' }, t('history.byTemplate', { name: detail.templateName })) : null,
																	),
																	detail.html ? h(ArticleSheet, { html: detail.html, device: 'phone' }) : h('pre', { className: 'sla-pre' }, detail.text || ''),
															  )
															: h('span', { className: 'sla-hint' }, t('history.noDetail')),
												  )
												: null,
										)
									}),
							  )
							: h(EmptyPage, {
									title: t('history.emptyTitle'),
									body: t('history.emptyBody'),
									action: h(
										Btn,
										{
											variant: 'primary',
											icon: h(IconPencil),
											onClick: () => {
												if (typeof onReuse === 'function') onReuse(null)
											},
										},
										t('history.emptyCta'),
									),
							  }),
					),
				),
			)
		}

		// 页头那颗小开关的三态（顺序固定：跟随系统 → 浅色 → 深色）
		const THEME_MODES = [
			{ key: 'system', labelKey: 'top.themeSystem', icon: IconAuto },
			{ key: 'light', labelKey: 'top.themeLight', icon: IconSun },
			{ key: 'dark', labelKey: 'top.themeDark', icon: IconMoon },
		]

		// ════════════════════════════════════════════════════════════════════
		// 主面板
		// ════════════════════════════════════════════════════════════════════
		function MainPanel() {
			const rootRef = useRef(null)
			const compact = useCompact(rootRef, 980)
			const hostSnap = useHostState()

			const [booted, setBooted] = useState(false)
			const [loadError, setLoadError] = useState(null)
			const [status, setStatus] = useState(null)
			const [settings, setSettings] = useState(null)
			const [themes, setThemes] = useState([])
			const [templates, setTemplates] = useState([])
			const [tab, setTab] = useState('compose')
			const [toast, setToast] = useState(null)
			const [seed, setSeed] = useState(null)
			const [langChoice, setLangChoice] = useState(() => {
				const stored = readLocal(LS_LANG)
				return stored === 'zh' || stored === 'en' ? stored : ''
			})
			const [themeMode, setThemeModeState] = useState(() => resolveThemeMode(readLocal(LS_THEME)))
			const [reloadKey, setReloadKey] = useState(0)
			// 预览列：跟沁园春那边一样放在内容左侧，随时能收起来
			const [previewOpen, setPreviewOpen] = useState(() => readLocal(LS_PREVIEW) !== '0')
			const togglePreview = useCallback(() => {
				setPreviewOpen((v) => {
					const next = !v
					writeLocal(LS_PREVIEW, next ? '1' : '0')
					return next
				})
			}, [])
			useEffect(() => {
				if (compact) setPreviewOpen(false)
			}, [compact])

			// 语言：本机手动选择 > 已引导过存下的设置 > 宿主 > 浏览器
			const lang = resolveLang(langChoice, settings, hostSnap.hostLang)
			if (lang !== currentLang) currentLang = lang
			const dark = themeMode === 'system' ? hostSnap.dark : themeMode === 'dark'

			const toastTimer = useRef(null)
			const showToast = useCallback((text, bad) => {
				if (!text) return
				setToast({ text: String(text), bad: !!bad, at: Date.now() })
			}, [])
			const hideToast = useCallback(() => setToast(null), [])

			// 装载一次：注入样式、开始盯宿主的明暗/语言
			useEffect(() => {
				ensureCss()
				startHostWatchers()
				return () => {
					if (toastTimer.current) clearTimeout(toastTimer.current)
				}
			}, [])

			// 把偏好写回 Host（失败只提一句，不拦着用）
			const persistSettings = useCallback(
				async (patch, quiet) => {
					try {
						const data = await api('/settings', { method: 'POST', body: { patch } })
						if (data && data.settings) setSettings(data.settings)
						return data && data.settings
					} catch (err) {
						if (!quiet) showToast(friendlyError(err).message, true)
						return null
					}
				},
				[showToast],
			)

			const refreshStatus = useCallback(
				async (quiet) => {
					try {
						const data = await api('/status')
						setStatus(data)
						if (data && data.settings) setSettings(data.settings)
						if (data && Array.isArray(data.themes)) setThemes(data.themes)
						if (data && Array.isArray(data.templates)) setTemplates(data.templates)
						setLoadError(null)
						return data
					} catch (err) {
						if (!quiet) setLoadError(friendlyError(err))
						return null
					} finally {
						setBooted(true)
					}
				},
				[],
			)

			const refreshTemplates = useCallback(async () => {
				try {
					const data = await api('/templates')
					setTemplates((data && data.templates) || [])
				} catch (err) {
					showToast(friendlyError(err).message, true)
				}
			}, [showToast])

			useEffect(() => {
				refreshStatus(false)
			}, [refreshStatus])

			// themeMode 初值来自设置（本机已经选过就尊重本机）
			const themeSyncedRef = useRef(false)
			useEffect(() => {
				if (themeSyncedRef.current || !settings) return
				themeSyncedRef.current = true
				const local = readLocal(LS_THEME)
				if (!local) {
					setThemeModeState(resolveThemeMode(settings.themeMode))
				}
			}, [settings])

			function changeThemeMode(next) {
				const mode = resolveThemeMode(next)
				setThemeModeState(mode)
				writeLocal(LS_THEME, mode)
				// 宿主有 theme 服务就一起切，别的面板也跟着变；没有就算了
				try {
					const theme = service('theme')
					if (theme && typeof theme.setTheme === 'function') theme.setTheme(mode)
				} catch (err) {
					/* 服务不可用时静默退化 */
				}
				if (settings) persistSettings({ themeMode: mode }, true)
			}

			function changeLang(next) {
				const value = next === 'en' ? 'en' : 'zh'
				setLangChoice(value)
				currentLang = value
				writeLocal(LS_LANG, value)
				// 宿主有 locale 服务就一起切（换语言不用刷新页面）
				try {
					const locale = service('locale')
					if (locale && typeof locale.setLocale === 'function') locale.setLocale(value)
				} catch (err) {
					/* 服务不可用时静默退化 */
				}
				if (settings) persistSettings({ lang: value }, true)
				// 让侧栏标题这类由宿主渲染的地方也换过来
				notifyHost()
			}

			function useTemplate(tpl) {
				if (!tpl) return
				setSeed({ nonce: Date.now(), templateId: tpl.id, name: tpl.name || tpl.sourceTitle || '' })
				setTab('compose')
			}

			function reuseHistory(item) {
				if (!item) {
					setTab('compose')
					return
				}
				setSeed({
					nonce: Date.now(),
					content: item.content || item.text || '',
					title: item.title || '',
					themeId: item.themeId || '',
					templateId: item.templateId || '',
					name: item.templateName || '',
				})
				setTab('compose')
			}

			function clearSeed() {
				setSeed(null)
			}

			function onDraftSaved() {
				setReloadKey((value) => value + 1)
				refreshStatus(true)
			}

			function applySettings(next) {
				if (!next) return
				setSettings(next)
				refreshStatus(true)
			}

			const loggedIn = !!(status && status.loggedIn)
			const loginTitle = loggedIn
				? t('top.loginOn')
				: settings && settings.lastAuth
				? t('top.loginOff')
				: t('top.loginUnknown')
			const backgroundProgress = status && status.progress ? status.progress : null

			const shell = h(
				'div',
				{
					className: 'sla-root',
					'data-theme': dark ? 'dark' : 'light',
					'data-size': compact ? 'compact' : undefined,
					ref: rootRef,
				},
				h(
					'div',
					{ className: 'sla-shell' },
					h(
						'aside',
						{ className: 'sla-rail' },
						h(
							'div',
							{ className: 'sla-railbrand' },
							h('span', { className: 'sla-railmark' }, h('img', { src: BASE + '/icon-36.png', alt: '', draggable: false })),
							h(
								'div',
								{ className: 'sla-railtext' },
								h('div', { className: 'sla-railname' }, t('app.title')),
								h('div', { className: 'sla-railpkg' }, t('app.tag')),
							),
						),
						h('div', { className: 'sla-navgroup' }, t('rail.group')),
						TABS.map((item) =>
							h(
								'button',
								{
									key: item.key,
									type: 'button',
									className: 'sla-nav' + (tab === item.key ? ' on' : ''),
									'aria-current': tab === item.key ? 'page' : undefined,
									onClick: () => setTab(item.key),
								},
								h('span', { className: 'sla-navdot', 'aria-hidden': 'true' }),
								h('span', null, t(item.labelKey)),
								item.key === 'templates' && templates.length ? h('span', { className: 'count' }, String(templates.length)) : null,
							),
						),
						h('div', { className: 'sla-navgroup' }, t('rail.view')),
						h(
							'button',
							{
								type: 'button',
								className: 'sla-nav' + (previewOpen ? ' on' : ''),
								'aria-pressed': previewOpen ? 'true' : 'false',
								onClick: togglePreview,
							},
							h('span', { className: 'sla-navdot', 'aria-hidden': 'true' }),
							h('span', null, t('rail.preview')),
							h('span', { className: 'count' }, previewOpen ? t('rail.on') : t('rail.off')),
						),
						h(
							'div',
							{ className: 'sla-railfoot' },
							h(
								'div',
								{ className: 'sla-railrow' },
								h('span', { className: 'sla-dot ' + (loggedIn ? 'on' : 'off'), title: loginTitle }),
								h('span', { className: 'sla-railver' }, loggedIn ? t('rail.loggedIn') : t('rail.loggedOut')),
							),
							h(
								'div',
								{ className: 'sla-railrow' },
								h(
									'button',
									{
										type: 'button',
										className: 'sla-iconbtn',
										title: lang === 'en' ? t('top.langTipZh') : t('top.langTipEn'),
										onClick: () => changeLang(lang === 'en' ? 'zh' : 'en'),
									},
									lang === 'en' ? t('top.langToZh') : t('top.langToEn'),
								),
								h(
									'div',
									{ className: 'sla-seg', role: 'group', 'aria-label': t('account.themeMode') },
									THEME_MODES.map((mode) =>
										h(
											'button',
											{
												key: mode.key,
												type: 'button',
												className: themeMode === mode.key ? 'on' : '',
												'aria-pressed': themeMode === mode.key ? 'true' : 'false',
												title: t(mode.labelKey),
												'aria-label': t(mode.labelKey),
												onClick: () => changeThemeMode(mode.key),
											},
											h(mode.icon),
										),
									),
								),
							),
							h('div', { className: 'sla-railrow' }, h('span', { className: 'sla-railver' }, t('rail.version'))),
						),
					),
				h(
					'div',
					{ className: 'sla-body' },
					!booted
						? h(
								'div',
								{ className: 'sla-page' },
								h(
									'div',
									{ className: 'sla-loading' },
									h('span', { className: 'sla-pencil' }),
									h('span', null, t('load.booting')),
								),
						  )
						: loadError
						? h(
								'div',
								{ className: 'sla-page' },
								h(
									Alert,
									{
										title: t('load.failTitle'),
										actions: h(
											'div',
											{ className: 'sla-btnrow' },
											h(Btn, { variant: 'primary', onClick: () => refreshStatus(false) }, t('common.retry')),
										),
									},
									loadError.message,
									loadError.hint ? h('span', { className: 'sla-hint' }, loadError.hint) : null,
							  ),
						  )
						: h(
								'div',
								null,
								h(
									'div',
									{ className: 'sla-pane', 'data-on': tab === 'compose' ? '1' : '0' },
									h(ComposePage, {
										settings,
										themes,
										templates,
										seed,
										clearSeed,
										onToast: showToast,
										onSettings: applySettings,
										onDraftSaved,
										authChanged: refreshStatus,
										compact,
										previewOpen,
										onPreviewOpen: togglePreview,
										backgroundProgress,
									}),
								),
								h(
									'div',
									{ className: 'sla-pane', 'data-on': tab === 'templates' ? '1' : '0' },
									h(TemplatesPage, {
										templates,
										onRefresh: refreshTemplates,
										onUse: useTemplate,
										onToast: showToast,
										compact,
									}),
								),
								h(
									'div',
									{ className: 'sla-pane', 'data-on': tab === 'account' ? '1' : '0' },
									h(AccountPage, {
										settings,
										onSettings: applySettings,
										status,
										onRefreshStatus: () => refreshStatus(true),
										onToast: showToast,
										themes,
										themeMode,
										onThemeMode: changeThemeMode,
										lang,
										onLang: changeLang,
										compact,
									}),
								),
								h(
									'div',
									{ className: 'sla-pane', 'data-on': tab === 'history' ? '1' : '0' },
									h(HistoryPage, {
										onToast: showToast,
										onReuse: reuseHistory,
										reloadKey,
										compact,
									}),
								),
						  ),
					),
				),
				h('div', { className: 'sla-dash', 'aria-hidden': 'true' }),
				h(Toast, { toast, onDone: hideToast }),
			)

			return shell
		}

		// ════════════════════════════════════════════════════════════════════
		// 插件入口
		// ════════════════════════════════════════════════════════════════════
		function apply(ctx) {
			pluginCtx = ctx || null
			try {
				ensureCss()
			} catch (err) {
				/* 注入样式失败也不该拖垮插件 */
			}
			try {
				startHostWatchers()
			} catch (err) {
				/* 忽略 */
			}
			try {
				listenHostEvents(ctx)
			} catch (err) {
				/* 忽略 */
			}
			if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function') return
			try {
				ctx.slots.inject('sidebar.panellist', () =>
					ctx.slots.register(
						{
							name: 'sidebar.panellist',
							id: PANEL,
							order: SIDEBAR_ORDER,
							// 函数形式：语言切换后侧栏标题跟着变
							label: () => t('app.title'),
						},
						EntryIcon,
					),
				)
			} catch (err) {
				/* 宿主没有这个插槽就跳过，不影响主面板 */
			}
			try {
				ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL }, MainPanel))
			} catch (err) {
				/* 忽略 */
			}
		}

		exports.isPlugin = true
		exports.inject = ['slots']
		exports.apply = apply
		// 方便其它插件/调试时复用同一份组件
		exports.MainPanel = MainPanel
		exports.ComposePage = ComposePage
		exports.TemplatesPage = TemplatesPage
		exports.AccountPage = AccountPage
		exports.HistoryPage = HistoryPage
		exports.PANEL = PANEL
		exports.__text = TEXT

		return module.exports
	}
})
