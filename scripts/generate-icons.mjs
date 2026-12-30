// Maintenance only. Pass the stylesheet from the font-awesome@4.7.0 package:
// node scripts/generate-icons.mjs /path/to/font-awesome/css/font-awesome.css
import { mkdir, readFile, writeFile } from "node:fs/promises";

const css = await readFile(process.argv[2] || "node_modules/font-awesome/css/font-awesome.css", "utf8");
const names = [...new Set(Array.from(css.matchAll(/\.(fa-[a-z0-9-]+):before/g), m => m[1]))].sort();
if (!css.includes("Font Awesome 4.7.0") || names.length !== 786) {
  throw new Error("Expected the Font Awesome 4.7.0 stylesheet with 786 icon classes");
}

// Match a complete name or a hyphen-delimited part (including variants like file-code-o).
const keywords = {
  "address-book": "通讯录 联系人", "address-card": "名片 联系人", adjust: "对比度 亮度",
  align: "对齐", amazon: "亚马逊 购物", ambulance: "救护车 医疗", anchor: "锚点",
  android: "安卓 手机", angle: "箭头 尖角", apple: "苹果 手机", archive: "归档 压缩包",
  arrow: "箭头", arrows: "方向 移动", at: "邮箱 艾特", automobile: "汽车",
  backward: "后退 快退", bank: "银行 金融", barcode: "条形码", bars: "菜单 列表",
  battery: "电池 电量", bed: "住宿 酒店", beer: "啤酒", bell: "铃铛 通知 提醒",
  bicycle: "自行车 骑行", binoculars: "望远镜", birthday: "生日 蛋糕", bitcoin: "比特币",
  bluetooth: "蓝牙", bold: "加粗 必应", bolt: "闪电 电力", bomb: "炸弹",
  book: "书籍 图书 阅读 文档", bookmark: "书签 收藏", briefcase: "工作 公文包 办公",
  bug: "漏洞 调试 虫子", building: "建筑 公司", bullhorn: "公告 广播", bus: "公交 交通",
  calculator: "计算器", calendar: "日历 日期 日程", camera: "相机 拍照 摄影",
  car: "汽车 交通", caret: "三角 箭头", cart: "购物车 商城", chain: "链接 链条",
  chart: "图表 统计 数据 分析", check: "对勾 确认 完成", chevron: "箭头",
  chrome: "谷歌 浏览器", circle: "圆形", clipboard: "剪贴板", clock: "时钟 时间",
  close: "关闭", cloud: "云 云盘 云存储", code: "代码 编程 开发", coffee: "咖啡",
  cog: "设置 齿轮 工具", cogs: "设置 齿轮 工具", comment: "评论 消息 聊天",
  commenting: "评论 消息 聊天", comments: "评论 消息 聊天 论坛 社交", compass: "指南针 导航",
  copy: "复制", "credit-card": "信用卡 支付", crop: "裁剪", cube: "立方体 模型",
  dashboard: "仪表盘 控制台", database: "数据库 存储", desktop: "桌面 电脑 显示器",
  diamond: "钻石", dollar: "美元 货币", down: "向下", download: "下载", dropbox: "云盘 网盘",
  edge: "微软 浏览器", edit: "编辑 修改", ellipsis: "更多 省略号", envelope: "邮件 邮箱 信封",
  exchange: "交换 转换", exclamation: "警告 提醒 感叹号", external: "外部 外链 跳转",
  eye: "查看 眼睛 预览", facebook: "脸书 社交", feed: "订阅 信息流", file: "文件 文档",
  files: "文件 文档", film: "电影 影视 视频", filter: "筛选 过滤", fire: "火焰 热门",
  firefox: "火狐 浏览器", flag: "旗帜 标记", flash: "闪电", flask: "实验 科学",
  folder: "文件夹 目录", font: "字体", forward: "前进 快进", gamepad: "游戏 手柄",
  gear: "设置 齿轮", gears: "设置 齿轮", gift: "礼物", git: "代码 版本控制 开发",
  github: "代码 仓库 开发 编程 开源 章鱼猫", gitlab: "代码 仓库 开发 编程",
  globe: "地球 全球 网络 网站 互联网", google: "谷歌 搜索", "graduation-cap": "毕业 学习 教育",
  group: "用户 团队 群组", hand: "手势", hdd: "硬盘 存储", headphones: "耳机 音乐",
  heart: "爱心 喜欢 收藏", heartbeat: "健康 心跳 监控", history: "历史 记录",
  home: "首页 主页 住宅 房子", hospital: "医院 医疗", hotel: "酒店 住宿", hourglass: "沙漏 等待 时间",
  image: "图片 照片 相册", inbox: "收件箱 邮箱", info: "信息 提示 关于", instagram: "照片 社交",
  key: "钥匙 密码", keyboard: "键盘", language: "语言 翻译", laptop: "笔记本 电脑",
  leaf: "叶子 自然", left: "向左", lightbulb: "灯泡 创意 灵感", link: "链接 网址 网站",
  linkedin: "领英 社交", linux: "系统 企鹅", list: "列表 清单", location: "位置 定位",
  lock: "锁 安全 密码", magic: "魔法 魔棒", magnet: "磁铁 磁力", mail: "邮件 邮箱",
  map: "地图 导航 位置 定位", microchip: "芯片 硬件", microphone: "麦克风 话筒 录音",
  minus: "减少 减号", mobile: "手机 移动", money: "钱 货币 金融", moon: "月亮 夜间 深色",
  movie: "电影 影视 视频", music: "音乐 音符 音频", news: "新闻 资讯", newspaper: "报纸 新闻 资讯",
  paint: "画笔 绘画 设计", "paper-plane": "纸飞机 发送", paperclip: "回形针 附件",
  pause: "暂停", paw: "爪子 宠物", paypal: "支付", pencil: "铅笔 编辑 写作", phone: "电话 通话",
  photo: "图片 照片 相册", picture: "图片 照片 相册", plane: "飞机 旅行", play: "播放 视频",
  plug: "插头 电源 插件", plus: "添加 加号 新增", podcast: "播客 音频", power: "电源 开关",
  print: "打印", puzzle: "拼图 插件", qq: "腾讯 聊天 企鹅", qrcode: "二维码 扫码",
  question: "问题 问号 帮助", refresh: "刷新 同步", right: "向右", road: "道路",
  rocket: "火箭 启动 加速", rss: "订阅 信息流", safari: "浏览器", save: "保存 存储",
  search: "搜索 查找 放大镜 引擎", send: "发送 纸飞机", server: "服务器 主机 运维",
  share: "分享 共享 转发", shield: "盾牌 安全 防护", shopping: "购物 商城 电商",
  signal: "信号 网络", sitemap: "站点地图 结构", sliders: "调节 设置", smile: "微笑 表情",
  snowflake: "雪花 冬天", sort: "排序", sound: "声音 音频", spinner: "加载 等待",
  spotify: "音乐 播放", "stack-overflow": "编程 开发 问答", star: "星星 收藏 评分 星标",
  steam: "游戏", sticky: "便签 笔记", stop: "停止", subway: "地铁 交通", sun: "太阳 白天 浅色",
  table: "表格", tablet: "平板", tag: "标签", tags: "标签", tasks: "任务 待办",
  telegram: "电报 聊天 纸飞机", television: "电视 视频", terminal: "终端 命令行 开发 编程",
  thermometer: "温度计", "thumbs-up": "点赞", ticket: "票券", times: "关闭 取消",
  toggle: "开关 切换", train: "火车 交通", trash: "删除 回收站 垃圾桶", tree: "树木 自然",
  trophy: "奖杯 排名", truck: "货车 快递 物流", tv: "电视 视频", twitter: "推特 社交",
  umbrella: "雨伞 天气", university: "学校 大学 教育", unlock: "解锁", up: "向上", upload: "上传",
  user: "用户 个人 账户 头像", users: "用户 团队 群组", video: "视频 录像 影视", volume: "音量 声音",
  warning: "警告 提醒", wechat: "微信 腾讯 聊天", weibo: "微博 社交", weixin: "微信 腾讯 聊天",
  wifi: "无线 网络 信号", wikipedia: "维基百科 知识", windows: "微软 系统", wordpress: "博客 网站",
  wrench: "扳手 工具 维修", yahoo: "雅虎 搜索", youtube: "油管 视频", zip: "压缩包",
};
const tags = Object.entries(keywords);
const catalog = Object.fromEntries(names.map(name => {
  const words = tags.filter(([part]) => `${name}-`.includes(`-${part}-`)).flatMap(([, text]) => text.split(" "));
  return [name, [...new Set(words)].join(" ")];
}));
const output = name => new URL(`../${name}`, import.meta.url);
await mkdir(output("assets"), { recursive: true });
await writeFile(output("js/icon-names.mjs"), `// Font Awesome 4.7.0 · Generated by scripts/generate-icons.mjs\nexport const iconNames = Object.freeze(${JSON.stringify(names, null, 2)});\n`);
await writeFile(output("assets/fa-4.7.json"), `${JSON.stringify(catalog, null, 2)}\n`);
