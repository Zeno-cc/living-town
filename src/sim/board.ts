// M02 口供板 + M13 流言变异可见（设计文档 §4.1 M02、M13）：
// 玩家听过的每条流言成为软木板卡片；可钉到居民名下、连冲突线生成问号；
// 在 NPC 日程节点时间、其位置 8 格内看到证据即可验证。
// 成功：confidence → 1.0、ttl +2、升级为 fact 写入 pinned；失败：confidence −0.2、标 stale。
// 变异版本（M13）落在 card.versions 上，板上可见同一条流言的两个版本。

import type {
  BoardCard,
  BoardQuestion,
  Rumor,
  RumorDetail,
  TestimonyBoard,
} from './state';

export const BOARD_UNLOCK_DAY = 3;
export const VERIFY_RANGE = 8;
export const VERIFY_CONFIDENCE = 1;
export const VERIFY_TTL_BONUS = 2;
export const FAIL_CONFIDENCE_PENALTY = 0.2;
export const VERIFY_REWARD_GOLD = 30;
export const VERIFY_REWARD_HEARTS = 1;

export function createBoard(): TestimonyBoard {
  return { cards: [], questions: [] };
}

export function boardUnlocked(day: number): boolean {
  return day >= BOARD_UNLOCK_DAY;
}

/** 把流言 detail 拼成一句可读的话（数字 / 程度词 / 时间）。 */
export function detailPhrase(detail: RumorDetail): string {
  const parts: string[] = [];
  if (detail.time) parts.push(detail.time);
  if (detail.number !== undefined) parts.push(`${detail.number} 次`);
  if (detail.degree) parts.push(detail.degree);
  return parts.length === 0 ? '' : `（${parts.join('，')}）`;
}

export function rumorSentence(claim: string, detail: RumorDetail): string {
  return `${claim}${detailPhrase(detail)}`;
}

export function cardVersion(card: BoardCard): string {
  return rumorSentence(card.claim, card.detail);
}

function copyDetail(detail: RumorDetail): RumorDetail {
  return { ...detail };
}

export interface BoardSync {
  added: number;
  changed: number;
}

/** 把当前流言同步进口供板：新流言加卡，变异过的流言追加一个版本。 */
export function syncBoard(board: TestimonyBoard, rumors: readonly Rumor[]): BoardSync {
  let added = 0;
  let changed = 0;
  for (const rumor of rumors) {
    const existing = board.cards.find((card) => card.rumorId === rumor.id);
    if (!existing) {
      board.cards.push({
        id: `c_${rumor.id}`,
        rumorId: rumor.id,
        subject: rumor.subject,
        claim: rumor.claim,
        detail: copyDetail(rumor.detail),
        valence: rumor.valence,
        confidence: rumor.confidence,
        ttl: rumor.ttl,
        sourceNpc: rumor.source,
        versions: [rumorSentence(rumor.claim, rumor.detail)],
        pinnedTo: null,
        links: [],
        status: 'open',
        delivered: false,
      });
      added += 1;
      continue;
    }
    existing.confidence = rumor.confidence;
    existing.ttl = rumor.ttl;
    const version = rumorSentence(existing.claim, rumor.detail);
    if (existing.versions[existing.versions.length - 1] !== version) {
      existing.detail = copyDetail(rumor.detail);
      existing.versions.push(version);
      changed += 1;
    }
  }
  return { added, changed };
}

export function findCard(board: TestimonyBoard, cardId: string): BoardCard | undefined {
  return board.cards.find((card) => card.id === cardId);
}

export function pinCard(board: TestimonyBoard, cardId: string, npcId: string): BoardCard | null {
  const card = findCard(board, cardId);
  if (!card) return null;
  card.pinnedTo = npcId;
  return card;
}

/** 同 subject 且 claim 或 valence 不同 → 冲突。 */
export function cardsConflict(a: BoardCard, b: BoardCard): boolean {
  if (a.id === b.id) return false;
  if (a.subject !== b.subject) return false;
  return a.claim !== b.claim || a.valence !== b.valence;
}

/** 两条冲突连线，生成一张问号卡。返回新建的问号，冲突不成立时返回 null。 */
export function linkCards(
  board: TestimonyBoard,
  aId: string,
  bId: string,
): BoardQuestion | null {
  const a = findCard(board, aId);
  const b = findCard(board, bId);
  if (!a || !b) return null;
  if (!cardsConflict(a, b)) return null;
  if (a.links.includes(b.id)) return board.questions.find((q) => q.a === a.id && q.b === b.id) ?? null;
  a.links.push(b.id);
  b.links.push(a.id);
  const question: BoardQuestion = {
    id: `q_${a.id}_${b.id}`,
    a: a.id,
    b: b.id,
    subject: a.subject,
    claimA: a.claim,
    claimB: b.claim,
    asked: false,
  };
  board.questions.push(question);
  return question;
}

export function askQuestion(board: TestimonyBoard, questionId: string): BoardQuestion | null {
  const question = board.questions.find((q) => q.id === questionId);
  if (!question) return null;
  question.asked = true;
  return question;
}

/** 验证位置条件：在日程节点的时间段内、离节点位置不超过 8 格。 */
export function withinVerifyRange(
  node: { x: number; y: number; from: number; to: number },
  player: { x: number; y: number },
  minutes: number,
): boolean {
  if (minutes < node.from || minutes > node.to) return false;
  const dx = Math.abs(node.x - player.x);
  const dy = Math.abs(node.y - player.y);
  return Math.max(dx, dy) <= VERIFY_RANGE;
}

export interface VerifyOutcome {
  ok: boolean;
  status: BoardCard['status'] | 'missing';
  card: BoardCard | null;
}

/** 验证成功：confidence → 1.0、ttl +2、标 verified。失败：confidence −0.2、标 stale。 */
export function verifyCard(board: TestimonyBoard, cardId: string, day: number): VerifyOutcome {
  const card = findCard(board, cardId);
  if (!card) return { ok: false, status: 'missing', card: null };
  if (card.status === 'verified') return { ok: true, status: 'verified', card };
  card.confidence = VERIFY_CONFIDENCE;
  card.ttl += VERIFY_TTL_BONUS;
  card.status = 'verified';
  card.verifiedDay = day;
  return { ok: true, status: 'verified', card };
}

export function failVerify(board: TestimonyBoard, cardId: string): VerifyOutcome {
  const card = findCard(board, cardId);
  if (!card) return { ok: false, status: 'missing', card: null };
  card.confidence = Math.max(0, card.confidence - FAIL_CONFIDENCE_PENALTY);
  card.status = 'stale';
  return { ok: false, status: 'stale', card };
}

/** 被验证的流言可当委托交付：钉在谁名下就交给谁。 */
export function canDeliver(card: BoardCard): boolean {
  return card.status === 'verified' && card.pinnedTo !== null && !card.delivered;
}

export function deliverCard(board: TestimonyBoard, cardId: string): BoardCard | null {
  const card = findCard(board, cardId);
  if (!card || !canDeliver(card)) return null;
  card.delivered = true;
  return card;
}

export function cardStatusLabel(card: BoardCard): string {
  if (card.delivered) return '已交付';
  if (card.status === 'verified') return '已验证';
  if (card.status === 'stale') return '存疑';
  return '待验证';
}

export interface BoardRow {
  card: BoardCard;
  label: string;
}

/** 口供板面板的展示行（UI 与测试共用）。 */
export function boardRows(board: TestimonyBoard): BoardRow[] {
  return board.cards.map((card) => ({
    card,
    label: `${card.pinnedTo ?? '未钉'} · ${cardVersion(card)} · ${cardStatusLabel(card)} · ${card.confidence.toFixed(2)}`,
  }));
}

export function boardQuestionLabel(question: BoardQuestion): string {
  return `？ ${question.claimA} / ${question.claimB}${question.asked ? '（已问）' : ''}`;
}
