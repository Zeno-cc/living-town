// 主线与短链数据表（设计文档 §6）：4 条主线 ×（3 节拍 + 终局），8 条短链 × 2 节拍。
// 每条节拍挂在一个可验证的触发事件上；口供板 / 错投的信 / 夜班 / 对白都是触发器。

import type { StoryId } from './state';

export type StoryTrigger =
  | { on: 'rumor'; claimContains: string }
  | { on: 'talk'; npcId: string; minDay?: number; region?: string }
  | { on: 'night_secret'; npcId: string }
  | { on: 'letter'; minDay?: number }
  | { on: 'board_link' }
  | { on: 'festival'; festival: string }
  | { on: 'action'; action: string }
  | { on: 'story_resolve'; npcId: string };

export interface StoryBeatDef {
  id: string;
  title: string;
  hint: string;
  trigger: StoryTrigger;
}

export interface MainEndingDef {
  title: string;
  hint: string;
  choices: string[];
  texts: string[];
}

export interface MainStoryDef {
  id: StoryId;
  title: string;
  premise: string;
  beats: [StoryBeatDef, StoryBeatDef, StoryBeatDef];
  ending: MainEndingDef;
  endingTrigger: StoryTrigger;
  resolveNpc: string;
  festival?: string;
}

export interface ShortStoryDef {
  npcId: string;
  title: string;
  beats: [StoryBeatDef, StoryBeatDef];
}

export const STORY_BEATS_PER_MAIN = 3;
export const STORY_BEATS_PER_SHORT = 2;

export const MAIN_STORIES: readonly MainStoryDef[] = [
  {
    id: 'A',
    title: '桥',
    premise: '老桥要修，石三不肯下手。',
    beats: [
      {
        id: 'A1',
        title: '听到「石三反对修桥」',
        hint: '去镇上问问修桥的事，听听这条流言。',
        trigger: { on: 'rumor', claimContains: '修桥' },
      },
      {
        id: 'A2',
        title: '白芷夜班时说桥的事',
        hint: '22:00 后白芷在后山夜班，去听她说。',
        trigger: { on: 'night_secret', npcId: 'baizhi' },
      },
      {
        id: 'A3',
        title: '在石三铺子里看到旧木料',
        hint: '听完白芷的话，去找石三聊聊。',
        trigger: { on: 'talk', npcId: 'shisan' },
      },
    ],
    ending: {
      title: '秋分宴上他把木料扛到桥头',
      hint: '三拍齐了：等秋分丰收宴，或找石三了结。',
      choices: [],
      texts: ['秋分宴上，石三把那捆旧木料扛到了桥头。'],
    },
    endingTrigger: { on: 'festival', festival: 'autumn_feast' },
    resolveNpc: 'shisan',
    festival: 'autumn_feast',
  },
  {
    id: 'B',
    title: '镇史',
    premise: '林砚整理镇史，缺了一页。',
    beats: [
      {
        id: 'B1',
        title: '错投的信',
        hint: '第 5 天雨天的错投信，送到或拆开一封。',
        trigger: { on: 'letter', minDay: 1 },
      },
      {
        id: 'B2',
        title: '夜晚小学窗口',
        hint: '22:00 后去小学找林砚，听夜里的秘密。',
        trigger: { on: 'night_secret', npcId: 'linyan' },
      },
      {
        id: 'B3',
        title: '口供板连出两条矛盾线',
        hint: '在口供板上把两条冲突的流言连起来。',
        trigger: { on: 'board_link' },
      },
    ],
    ending: {
      title: '冬至守夜，阿歌念出那一页',
      hint: '三拍齐了：等冬至守夜，或找阿歌了结。',
      choices: [],
      texts: ['冬至守夜，阿歌念出了镇史缺的那一页。'],
    },
    endingTrigger: { on: 'festival', festival: 'winter_vigil' },
    resolveNpc: 'age',
    festival: 'winter_vigil',
  },
  {
    id: 'C',
    title: '灯塔',
    premise: '灯塔的灯去年不亮了。',
    beats: [
      {
        id: 'C1',
        title: '酒馆的便宜酒',
        hint: '去酒馆找老麦，问问他那壶便宜酒。',
        trigger: { on: 'talk', npcId: 'laomai' },
      },
      {
        id: 'C2',
        title: '夜班采集',
        hint: '22:00 后去灯塔，听阿歌说夜里的秘密。',
        trigger: { on: 'night_secret', npcId: 'age' },
      },
      {
        id: 'C3',
        title: '码头看到的船',
        hint: '去渡口找阿潮，问问夜里的船。',
        trigger: { on: 'talk', npcId: 'achao', region: 'river' },
      },
    ],
    ending: {
      title: '你替他修灯，或替他撒谎',
      hint: '三拍齐了：去渡口找阿潮，做出你的选择。',
      choices: ['替他修灯', '替他撒谎'],
      texts: ['你替阿潮把灯塔的灯修好了。', '你替阿潮隐瞒了灯塔的灯为什么灭着。'],
    },
    endingTrigger: { on: 'story_resolve', npcId: 'achao' },
    resolveNpc: 'achao',
  },
  {
    id: 'D',
    title: '买主',
    premise: '外地有人想买地。',
    beats: [
      {
        id: 'D1',
        title: '周棠的报价',
        hint: '去种子店找周棠，问问外地的报价。',
        trigger: { on: 'talk', npcId: 'zhoutang' },
      },
      {
        id: 'D2',
        title: '账本页',
        hint: '再找一次周棠，翻到十年前的账本页。',
        trigger: { on: 'talk', npcId: 'zhoutang' },
      },
      {
        id: 'D3',
        title: '镇民开始传「你要卖地」',
        hint: '等镇上关于你卖地的流言传开。',
        trigger: { on: 'rumor', claimContains: '卖地' },
      },
    ],
    ending: {
      title: '玩家在集市上公开回答',
      hint: '三拍齐了：找周棠公开回答，或等春分集市。',
      choices: ['公开拒绝买主', '当众谈个价钱'],
      texts: ['你在集市上当众拒绝了买主。', '你在集市上当着全镇的面谈了个价钱。'],
    },
    endingTrigger: { on: 'story_resolve', npcId: 'zhoutang' },
    resolveNpc: 'zhoutang',
    festival: 'spring_market',
  },
];

export const SHORT_STORIES: readonly ShortStoryDef[] = [
  {
    npcId: 'alan',
    title: '这块地三年没翻过',
    beats: [
      { id: 'S_alan_1', title: '听阿岚说这块地', hint: '第 1 天起和邻居阿岚聊聊。', trigger: { on: 'talk', npcId: 'alan', minDay: 1 } },
      { id: 'S_alan_2', title: '亲手翻第一块地', hint: '在地里锄一次地。', trigger: { on: 'action', action: 'till' } },
    ],
  },
  {
    npcId: 'suhe',
    title: '面包的酸味',
    beats: [
      { id: 'S_suhe_1', title: '苏禾说起面包', hint: '第 4 天起找花匠苏禾。', trigger: { on: 'talk', npcId: 'suhe', minDay: 4 } },
      { id: 'S_suhe_2', title: '送苏禾一份心意', hint: '送一份礼物给苏禾。', trigger: { on: 'action', action: 'gift' } },
    ],
  },
  {
    npcId: 'xiaoman',
    title: '花坛底下的旧玻璃',
    beats: [
      { id: 'S_xiaoman_1', title: '小满提到旧玻璃', hint: '第 10 天起找邮差小满。', trigger: { on: 'talk', npcId: 'xiaoman', minDay: 10 } },
      { id: 'S_xiaoman_2', title: '和小满再看一次花坛', hint: '之后再找小满说说话。', trigger: { on: 'talk', npcId: 'xiaoman', minDay: 10 } },
    ],
  },
  {
    npcId: 'shisan',
    title: '木料色板解读',
    beats: [
      { id: 'S_shisan_1', title: '石三讲木料色板', hint: '第 12 天起找石匠石三。', trigger: { on: 'talk', npcId: 'shisan', minDay: 12 } },
      { id: 'S_shisan_2', title: '砍一根木头给石三看', hint: '砍一次树。', trigger: { on: 'action', action: 'chop' } },
    ],
  },
  {
    npcId: 'axun',
    title: '错投的信',
    beats: [
      { id: 'S_axun_1', title: '阿迅把信放错门牌', hint: '第 5 天雨天到邮局附近看看错投的信。', trigger: { on: 'letter', minDay: 5 } },
      { id: 'S_axun_2', title: '把信送到或拆开', hint: '处理一封错投的信。', trigger: { on: 'letter', minDay: 5 } },
    ],
  },
  {
    npcId: 'baizhi',
    title: '月光草',
    beats: [
      { id: 'S_baizhi_1', title: '白芷说起月光草', hint: '第 9 天起找药师白芷。', trigger: { on: 'talk', npcId: 'baizhi', minDay: 9 } },
      { id: 'S_baizhi_2', title: '采一次草药', hint: '在采集点采一次东西。', trigger: { on: 'action', action: 'gather' } },
    ],
  },
  {
    npcId: 'wenyuan',
    title: '账本',
    beats: [
      { id: 'S_wenyuan_1', title: '闻远提起账本', hint: '第 7 天起找镇长闻远。', trigger: { on: 'talk', npcId: 'wenyuan', minDay: 7 } },
      { id: 'S_wenyuan_2', title: '往共建基金里捐一次', hint: '账本贴出来时捐 50 金币。', trigger: { on: 'action', action: 'donate' } },
    ],
  },
  {
    npcId: 'linyan',
    title: '缺页',
    beats: [
      { id: 'S_linyan_1', title: '林砚说起缺页', hint: '第 14 天起找老师林砚。', trigger: { on: 'talk', npcId: 'linyan', minDay: 14 } },
      { id: 'S_linyan_2', title: '夜里的小学窗口', hint: '22:00 后听林砚的夜话。', trigger: { on: 'night_secret', npcId: 'linyan' } },
    ],
  },
];

export function mainStoryDef(id: StoryId): MainStoryDef | undefined {
  return MAIN_STORIES.find((story) => story.id === id);
}

export function shortStoryDef(npcId: string): ShortStoryDef | undefined {
  return SHORT_STORIES.find((story) => story.npcId === npcId);
}
