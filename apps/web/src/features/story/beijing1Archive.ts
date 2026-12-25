// Generated offline by apps/web/scripts/extract-beijing1.mjs from V7 supplemental trial records.
// Static local archive inside apps/web/src — zero external file or network dependency at runtime.
import type { TravelMode } from "@hedian/contracts";

export interface ArchivedMember {
  readonly station: string;
  readonly mode: TravelMode;
  readonly limit: number;
}

export interface ArchivedCandidate {
  readonly name: string;
  readonly seconds: readonly number[];
}

export interface Beijing1Archive {
  readonly id: string;
  readonly city: string;
  readonly dateTime: string;
  readonly checked: number;
  readonly feasible: number;
  readonly amapSentCalls: number;
  readonly amapCacheHits: number;
  readonly qianyuCredits: number;
  readonly timeComparable: boolean;
  readonly members: readonly ArchivedMember[];
  readonly ranked: readonly ArchivedCandidate[];
  readonly midpoint: readonly number[];
}

export type BeijingArchive = Beijing1Archive;

export interface ArchivedTrialGroup {
  readonly id: string;
  readonly memberCount: number;
  readonly checked: number;
  readonly feasible: number;
  readonly ranked: readonly ArchivedCandidate[];
}

export const BEIJING_NORTH_ARCHIVE: BeijingArchive = {
  "id": "beijing",
  "city": "北京",
  "dateTime": "2026-12-15T18:30:00+08:00",
  "checked": 6,
  "feasible": 6,
  "amapSentCalls": 1,
  "amapCacheHits": 53,
  "qianyuCredits": 0,
  "timeComparable": true,
  "members": [
    {
      "station": "望京站",
      "mode": "transit",
      "limit": 100
    },
    {
      "station": "西二旗站",
      "mode": "driving",
      "limit": 100
    },
    {
      "station": "国贸站",
      "mode": "transit",
      "limit": 100
    },
    {
      "station": "中关村站",
      "mode": "bicycling",
      "limit": 100
    }
  ],
  "ranked": [
    {
      "name": "唐人街购物中心",
      "seconds": [
        2939,
        2328,
        2945,
        1700
      ]
    },
    {
      "name": "313羊庄·铁锅烀羊肉(民族园店)",
      "seconds": [
        3187,
        2182,
        3025,
        1603
      ]
    },
    {
      "name": "伊穆清西北滩羊宴(亚运村店)",
      "seconds": [
        3200,
        2184,
        3013,
        1607
      ]
    },
    {
      "name": "老北京百年卤煮(志新桥店)",
      "seconds": [
        2777,
        1805,
        3541,
        1176
      ]
    },
    {
      "name": "后海北苑",
      "seconds": [
        3642,
        2363,
        3158,
        2346
      ]
    },
    {
      "name": "清真刘记爆肚",
      "seconds": [
        3993,
        2235,
        3005,
        2131
      ]
    }
  ],
  "midpoint": [
    3275,
    2294,
    3516,
    1694
  ]
};

export const BEIJING1_ARCHIVE: Beijing1Archive = {
  "id": "beijing-1",
  "city": "北京",
  "dateTime": "2026-12-15T18:30:00+08:00",
  "checked": 6,
  "feasible": 6,
  "amapSentCalls": 54,
  "amapCacheHits": 0,
  "qianyuCredits": 0,
  "timeComparable": true,
  "members": [
    {
      "station": "天宫院",
      "mode": "transit",
      "limit": 95
    },
    {
      "station": "国贸",
      "mode": "driving",
      "limit": 74
    },
    {
      "station": "六里桥",
      "mode": "bicycling",
      "limit": 81
    },
    {
      "station": "宋家庄",
      "mode": "transit",
      "limit": 89
    }
  ],
  "ranked": [
    {
      "name": "鸿坤广场购物中心",
      "seconds": [
        3199,
        2087,
        3477,
        3104
      ]
    },
    {
      "name": "秋风渡老北京涮肉·羊蝎子·烧烤(西红门店)",
      "seconds": [
        4338,
        2024,
        3680,
        3270
      ]
    },
    {
      "name": "TIANWU COFFEE",
      "seconds": [
        3415,
        2178,
        4037,
        3265
      ]
    },
    {
      "name": "海拉尔蒙古包(南苑店)",
      "seconds": [
        4241,
        1936,
        3887,
        3839
      ]
    },
    {
      "name": "壹拾叁餐厅",
      "seconds": [
        4235,
        1825,
        1687,
        2071
      ]
    },
    {
      "name": "牛街马记清真熟食店(南苑大集店)",
      "seconds": [
        4308,
        1872,
        3659,
        3171
      ]
    }
  ],
  "midpoint": [
    4677,
    1463,
    3355,
    3513
  ]
};

export const BEIJING_ARCHIVES = {
  beijing: BEIJING_NORTH_ARCHIVE,
  "beijing-1": BEIJING1_ARCHIVE,
} as const;

export type BeijingCaseId = keyof typeof BEIJING_ARCHIVES;

export const DEFAULT_BEIJING_CASE_ID: BeijingCaseId = "beijing";

export const V7_TRIALS_ARCHIVE: readonly ArchivedTrialGroup[] = [
  {
    "id": "beijing",
    "memberCount": 4,
    "checked": 6,
    "feasible": 6,
    "ranked": [
      {
        "name": "唐人街购物中心",
        "seconds": [
          2939,
          2328,
          2945,
          1700
        ]
      },
      {
        "name": "313羊庄·铁锅烀羊肉(民族园店)",
        "seconds": [
          3187,
          2182,
          3025,
          1603
        ]
      },
      {
        "name": "伊穆清西北滩羊宴(亚运村店)",
        "seconds": [
          3200,
          2184,
          3013,
          1607
        ]
      },
      {
        "name": "老北京百年卤煮(志新桥店)",
        "seconds": [
          2777,
          1805,
          3541,
          1176
        ]
      },
      {
        "name": "后海北苑",
        "seconds": [
          3642,
          2363,
          3158,
          2346
        ]
      },
      {
        "name": "清真刘记爆肚",
        "seconds": [
          3993,
          2235,
          3005,
          2131
        ]
      }
    ]
  },
  {
    "id": "beijing-family",
    "memberCount": 4,
    "checked": 6,
    "feasible": 2,
    "ranked": [
      {
        "name": "宝瑞门钉肉饼店(总店)",
        "seconds": [
          3078,
          4171,
          2165,
          1522
        ]
      },
      {
        "name": "佰隆大厦",
        "seconds": [
          3370,
          4315,
          1600,
          2002
        ]
      }
    ]
  },
  {
    "id": "beijing-team",
    "memberCount": 8,
    "checked": 6,
    "feasible": 6,
    "ranked": [
      {
        "name": "新华百货CCmall(新街口店)",
        "seconds": [
          1811,
          3440,
          2665,
          2024,
          1322,
          2842,
          512,
          1676
        ]
      },
      {
        "name": "护国新天地",
        "seconds": [
          2061,
          3849,
          2592,
          2337,
          1706,
          2796,
          618,
          1878
        ]
      },
      {
        "name": "凯德MALL(西直门店)",
        "seconds": [
          1964,
          3713,
          2938,
          1768,
          1516,
          2990,
          131,
          1791
        ]
      },
      {
        "name": "洪福亮酒家(南草厂街店)",
        "seconds": [
          2084,
          4039,
          2802,
          2065,
          1249,
          2994,
          346,
          1615
        ]
      },
      {
        "name": "中海商务中心",
        "seconds": [
          2114,
          3859,
          2600,
          2216,
          1400,
          2596,
          497,
          1534
        ]
      },
      {
        "name": "JKFUN商城",
        "seconds": [
          2026,
          4322,
          3120,
          1723,
          1304,
          3324,
          286,
          1642
        ]
      }
    ]
  },
  {
    "id": "beijing-1",
    "memberCount": 4,
    "checked": 6,
    "feasible": 6,
    "ranked": [
      {
        "name": "鸿坤广场购物中心",
        "seconds": [
          3199,
          2087,
          3477,
          3104
        ]
      },
      {
        "name": "秋风渡老北京涮肉·羊蝎子·烧烤(西红门店)",
        "seconds": [
          4338,
          2024,
          3680,
          3270
        ]
      },
      {
        "name": "TIANWU COFFEE",
        "seconds": [
          3415,
          2178,
          4037,
          3265
        ]
      },
      {
        "name": "海拉尔蒙古包(南苑店)",
        "seconds": [
          4241,
          1936,
          3887,
          3839
        ]
      },
      {
        "name": "壹拾叁餐厅",
        "seconds": [
          4235,
          1825,
          1687,
          2071
        ]
      },
      {
        "name": "牛街马记清真熟食店(南苑大集店)",
        "seconds": [
          4308,
          1872,
          3659,
          3171
        ]
      }
    ]
  },
  {
    "id": "shanghai-1",
    "memberCount": 3,
    "checked": 6,
    "feasible": 6,
    "ranked": [
      {
        "name": "亚太盛汇A.P.PLAZA",
        "seconds": [
          1312,
          892,
          1371
        ]
      },
      {
        "name": "老谭东北菜(峨山路店)",
        "seconds": [
          1933,
          974,
          1133
        ]
      },
      {
        "name": "虎头囍越越泰料理·小酒馆(花木时光里店)",
        "seconds": [
          1995,
          862,
          1345
        ]
      },
      {
        "name": "黔香阁·味(花木店)",
        "seconds": [
          2311,
          693,
          1354
        ]
      },
      {
        "name": "平壤高丽馆(松林路)",
        "seconds": [
          1684,
          1104,
          1221
        ]
      },
      {
        "name": "米唐甘草海鲜火锅(松林路店)",
        "seconds": [
          1706,
          1100,
          1208
        ]
      }
    ]
  },
  {
    "id": "hangzhou-1",
    "memberCount": 4,
    "checked": 6,
    "feasible": 5,
    "ranked": [
      {
        "name": "江南荟商业中心(火车东站东广场店)",
        "seconds": [
          1663,
          2924,
          372,
          2164
        ]
      },
      {
        "name": "杭州东站万象汇",
        "seconds": [
          1652,
          3008,
          497,
          2407
        ]
      },
      {
        "name": "赵彡野长安食集",
        "seconds": [
          1800,
          3199,
          1728,
          3539
        ]
      },
      {
        "name": "盈二家宴中心(盈二佳苑店)",
        "seconds": [
          1829,
          3418,
          2382,
          4265
        ]
      },
      {
        "name": "青小满·搞一口夜宵(钱江世纪城分摊)",
        "seconds": [
          1948,
          3550,
          2159,
          3453
        ]
      }
    ]
  },
  {
    "id": "chengdu-1",
    "memberCount": 3,
    "checked": 6,
    "feasible": 6,
    "ranked": [
      {
        "name": "凯德广场(魅力城店)",
        "seconds": [
          1440,
          1832,
          2689
        ]
      },
      {
        "name": "蜀瑞茶楼",
        "seconds": [
          1414,
          2132,
          2634
        ]
      },
      {
        "name": "茶麻古道大茶楼",
        "seconds": [
          1369,
          2208,
          2943
        ]
      },
      {
        "name": "领峰商业",
        "seconds": [
          1325,
          1734,
          3847
        ]
      },
      {
        "name": "刘一碗·厨忆(雄飞生活广场店)",
        "seconds": [
          1920,
          2594,
          4704
        ]
      },
      {
        "name": "阮家老房子",
        "seconds": [
          1898,
          2815,
          5571
        ]
      }
    ]
  },
  {
    "id": "shenzhen-1",
    "memberCount": 4,
    "checked": 6,
    "feasible": 6,
    "ranked": [
      {
        "name": "潮悦牛肉火锅城(水贝店)",
        "seconds": [
          2804,
          1633,
          3126,
          367
        ]
      },
      {
        "name": "IBC MALL",
        "seconds": [
          2577,
          1871,
          3179,
          78
        ]
      },
      {
        "name": "一碗云吞",
        "seconds": [
          2832,
          1729,
          3205,
          352
        ]
      },
      {
        "name": "ror coffee roasters",
        "seconds": [
          2700,
          1732,
          3219,
          92
        ]
      },
      {
        "name": "三胖子下饭菜(罗岗店)",
        "seconds": [
          2873,
          2210,
          3919,
          770
        ]
      },
      {
        "name": "聚宝商业中心",
        "seconds": [
          3823,
          1750,
          3824,
          1113
        ]
      }
    ]
  }
];
