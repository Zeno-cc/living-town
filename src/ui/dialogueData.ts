// 模板对话占位（W7 的对话管线与 LLM 接入前的可用替身）。

import { CROPS } from '../sim/constants';
import type { GameState } from '../sim/state';

export const NPC_INFO: Record<string, { name: string; title: string }> = {
  alan: { name: '阿岚', title: '住在农场边上的邻居' },
  suhe: { name: '苏禾', title: '广场的花匠' },
  zhoutang: { name: '周棠', title: '种子店老板' },
  laomai: { name: '老麦', title: '酒馆老板' },
  achao: { name: '阿潮', title: '渡口的摆渡人' },
  linyan: { name: '林砚', title: '镇上小学的老师' },
  shisan: { name: '石三', title: '修桥铺路的石匠' },
  xiaoman: { name: '小满', title: '跑遍全镇的邮差' },
};

export const DIALOG_OPTIONS = ['问问镇上的事', '送点东西', '先走了', '自由输入…'] as const;

export const DIALOG_OPTION_COUNT = DIALOG_OPTIONS.length;

export function npcName(npcId: string): string {
  return NPC_INFO[npcId]?.name ?? npcId;
}

export function npcTitle(npcId: string): string {
  return NPC_INFO[npcId]?.title ?? '镇上居民';
}

export function greeting(npcId: string, state: GameState): string {
  switch (npcId) {
    case 'alan':
      return state.day <= 1
        ? '这块地三年没翻过了，土还行。'
        : `第 ${state.day} 天了，地翻得怎么样？`;
    case 'zhoutang':
      return state.day > 1
        ? '你昨天种了防风草？店里新到了土豆种子。'
        : `种子店 09:00 开门，防风草种子 ${CROPS.parsnip.seedPrice} 金币一包。`;
    case 'laomai':
      return '酒馆晚上才热闹，白天来做什么？';
    default:
      return '你好。';
  }
}

export function optionResponse(npcId: string, option: number, state: GameState): string {
  if (option === 0) {
    switch (npcId) {
      case 'alan':
        return '镇上的人都说，河那边的灯晚上会亮到很晚。';
      case 'zhoutang':
        return `告示板上每天都有新委托，回本还得看 ${CROPS.potato.name} 的价。`;
      case 'laomai':
        return '想听新鲜事？晚上来酒馆，坐靠窗那桌。';
      default:
        return '没什么好说的。';
    }
  }
  if (option === 1) {
    return `你把一点心意递给${npcName(npcId)}，对方收下了。（送礼流程占位）`;
  }
  if (option === 2) {
    return '';
  }
  return `（自由输入占位）「${state.flags['last_free_input'] ? '' : '……'}」`;
}

export function optionLabel(index: number): string {
  return DIALOG_OPTIONS[index] ?? '';
}
