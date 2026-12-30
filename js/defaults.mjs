// 内置默认搜索引擎与模块：迁移自 v2.1.1 的 js/app.js，并补齐 v2 字段。
// 每次调用返回全新的对象，避免调用方修改后污染后续默认值。

export function getDefaultSearchEngines() {
  return [
    {
      id: 1,
      name: "Google",
      searchUrl: "https://www.google.com/search",
      homeUrl: "https://www.google.com",
      queryParam: "q",
      icon: "fa-google",
    },
    {
      id: 2,
      name: "Bing",
      searchUrl: "https://www.bing.com/search",
      homeUrl: "https://www.bing.com",
      queryParam: "q",
      icon: "fa-bold",
    },
    {
      id: 3,
      name: "Baidu",
      searchUrl: "https://www.baidu.com/s",
      homeUrl: "https://www.baidu.com",
      queryParam: "wd",
      icon: "fa-search",
    },
  ];
}

export function getDefaultModules() {
  return [
    {
      id: 1,
      title: "常用 - 国内",
      collapsed: false,
      links: [
        {
          id: 1,
          title: "知乎",
          url: "https://www.zhihu.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-comments",
        },
        {
          id: 2,
          title: "BiliBili",
          url: "https://www.bilibili.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-video-camera",
        },
        {
          id: 3,
          title: "网易云音乐",
          url: "https://music.163.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-music",
        },
      ],
    },
    {
      id: 2,
      title: "常用 - 国外",
      collapsed: false,
      links: [
        {
          id: 1,
          title: "Youtube",
          url: "https://www.youtube.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-youtube",
        },
        {
          id: 2,
          title: "Twitter",
          url: "https://www.twitter.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-twitter",
        },
        {
          id: 3,
          title: "Gmail",
          url: "https://mail.google.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-envelope-o",
        },
      ],
    },
    {
      id: 3,
      title: "开发与工具",
      collapsed: false,
      links: [
        {
          id: 1,
          title: "GitHub",
          url: "https://github.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-github",
        },
        {
          id: 2,
          title: "StackOverflow",
          url: "https://stackoverflow.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-stack-overflow",
        },
        {
          id: 3,
          title: "Google 翻译",
          url: "https://translate.google.com/",
          aliases: [],
          iconType: "fa",
          icon: "fa-language",
        },
      ],
    },
  ];
}
