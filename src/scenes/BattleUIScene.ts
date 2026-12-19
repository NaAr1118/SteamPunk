import Phaser from 'phaser';
import {
  ACTION_LABELS,
  type ActionType,
  type BattleState,
  CLEAVE_DAMAGE,
  COLLISION_DAMAGE,
  HEAL_AMOUNT,
  HEAL_RANGE,
  KINDS,
  LEAP_MIN,
  LEAP_RANGE,
  MARK_RADIUS,
  MARK_RANGE,
  MARK_PHASES,
  type Outcome,
  PHASES_PER_TURN,
  type Unit,
  actionDelay,
  getUnit,
  isMarked,
  markPhasesLeft,
  phaseIndex,
} from '../logic/battle';
import { canChoose } from '../logic/command';
import type { BattleController } from './BattleScene';
import { COLORS, FONT, drawUnitIcon } from './theme';

const PANEL_W = 220;
const PANEL_TOP = 76;
const PANEL_H = 400;
const SLIDE_MS = 300;

const TARGET_HINT: Record<ActionType, string> = {
  move: '이동: 인접 타일을 고르세요 (캐릭터가 비켜 주면 들어감)',
  attack: '공격: 범위 안의 적을 고르세요',
  leap: `도약: ${LEAP_MIN}~${LEAP_RANGE}칸 거리의 타일을 고르세요 (1페이즈 대기 후 착지, 막히면 옆 칸)`,
  cleave: '베기: 방향을 고르세요 (그 방향과 양옆 1칸)',
  heal: '치유: 1칸 안의 아군을 고르세요',
  mark: '표식: 2칸 안의 타일을 고르세요 (1페이즈 뒤 표식, 그다음 페이즈부터 3페이즈간 피해 2배)',
};

const RESULT_TEXT: Record<Exclude<Outcome, 'ongoing'>, string> = {
  victory: '승리',
  defeat: '패배',
  draw: '무승부',
};

interface Button {
  readonly root: Phaser.GameObjects.Container;
  enabled: boolean;
}

/**
 * Screen-space UI over the battle field (not affected by the camera zoom):
 * turn counter, hint, the side panels of the selected unit,
 * the "전투 시작" button while picking a target, and the result screen.
 */
export class BattleUIScene extends Phaser.Scene {
  private ctl!: BattleController;
  private turnText!: Phaser.GameObjects.Text;
  private phasePips!: Phaser.GameObjects.Graphics;
  private phaseText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private leftPanel!: Phaser.GameObjects.Container;
  private rightPanel!: Phaser.GameObjects.Container;
  private leftContent!: Phaser.GameObjects.Container;
  private rightContent!: Phaser.GameObjects.Container;
  private panelsOpen = false;
  private buttons = new Map<string, Button>();
  private confirmButton!: Button;
  private resultLayer!: Phaser.GameObjects.Container;
  private resultText!: Phaser.GameObjects.Text;

  constructor() {
    super('BattleUI');
  }

  init(data: { controller: BattleController }): void {
    this.ctl = data.controller;
    this.panelsOpen = false;
    this.buttons.clear();
  }

  create(): void {
    const { width, height } = this.scale;
    this.turnText = this.add
      .text(24, 18, '', { fontFamily: FONT, fontSize: '28px', color: COLORS.text })
      .setStroke('#1b140e', 4);
    this.phasePips = this.add.graphics({ x: 26, y: 66 });
    this.phaseText = this.add
      .text(26 + PHASES_PER_TURN * 22, 66, '', { fontFamily: FONT, fontSize: '15px', color: COLORS.dimText })
      .setOrigin(0, 0.5)
      .setStroke('#1b140e', 3);
    this.hintText = this.add
      .text(width / 2, 30, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.dimText })
      .setOrigin(0.5)
      .setStroke('#1b140e', 4);

    this.leftPanel = this.makePanel(-PANEL_W, '캐릭터 정보');
    this.leftContent = this.add.container(0, 0);
    this.leftPanel.add(this.leftContent);
    this.rightPanel = this.makePanel(width, '행동');
    this.rightContent = this.add.container(0, 0);
    this.rightPanel.add(this.rightContent);

    this.confirmButton = this.makeButton('start-combat', width - 100, height - 30, 160, 40, '전투 시작', () =>
      this.ctl.startCombat(),
    );
    this.createResultLayer();

    this.ctl.attach(this);
  }

  /** Redraws everything from the controller's battle and command state. */
  render(): void {
    const battle = this.ctl.battle();
    const cmd = this.ctl.command();
    const unit = cmd.mode === 'idle' ? undefined : getUnit(battle, cmd.unitId);

    this.turnText.setText(`턴 ${battle.turn}`);
    this.phaseText.setText(`페이즈 ${battle.phase}/${PHASES_PER_TURN}`);
    this.drawPhasePips(battle.phase);
    this.hintText.setText(this.hint(battle));

    if (cmd.mode === 'selected' && unit) this.fillPanels(battle, unit);
    this.slidePanels(cmd.mode === 'selected');

    const result = this.ctl.outcome();
    this.confirmButton.root.setVisible(cmd.mode === 'idle' && result === 'ongoing' && !this.ctl.busy());
    this.setEnabled(this.confirmButton, this.ctl.canStart());

    const showResult = result !== 'ongoing' && !this.ctl.busy();
    this.resultLayer.setVisible(showResult);
    (this.resultLayer.getByName('blocker') as Phaser.GameObjects.Rectangle).input!.enabled = showResult;
    if (showResult) this.resultText.setText(RESULT_TEXT[result as Exclude<Outcome, 'ongoing'>]);
  }

  /** One gear-like pip per phase of the turn: done, current, still to come. */
  private drawPhasePips(phase: number): void {
    const g = this.phasePips;
    g.clear();
    for (let i = 1; i <= PHASES_PER_TURN; i++) {
      const x = 8 + (i - 1) * 22;
      g.fillStyle(i < phase ? COLORS.copper : i === phase ? COLORS.brass : COLORS.dark, 1);
      g.fillCircle(x, 0, 7);
      g.lineStyle(2, i === phase ? 0xfff3c4 : COLORS.tileEdge, 1);
      g.strokeCircle(x, 0, 7);
    }
  }

  /** Screen position and state of a named button, for tests. */
  buttonInfo(name: string): { x: number; y: number; enabled: boolean } | null {
    const b = this.buttons.get(name);
    if (!b || !b.root.active || !this.shown(b.root)) return null;
    const m = b.root.getWorldTransformMatrix();
    return { x: m.tx, y: m.ty, enabled: b.enabled };
  }

  private shown(o: Phaser.GameObjects.Container): boolean {
    for (let c: Phaser.GameObjects.Container | null = o; c; c = c.parentContainer) if (!c.visible) return false;
    return true;
  }

  isSettled(): boolean {
    return !this.tweens.isTweening(this.leftPanel) && !this.tweens.isTweening(this.rightPanel);
  }

  private hint(battle: BattleState): string {
    const cmd = this.ctl.command();
    switch (cmd.mode) {
      case 'idle': {
        if (this.ctl.busy()) return '전투 중...';
        if (this.ctl.outcome() !== 'ongoing') return '';
        // Units waiting on a delayed action take no orders this phase.
        const free = battle.units.filter((u) => u.team === 'player' && !u.charge);
        const waiting = battle.units.filter((u) => u.team === 'player' && u.charge).length;
        const given = free.filter((u) => this.ctl.orders().has(u.id)).length;
        const wait = waiting > 0 ? ` · 대기 중 ${waiting}` : '';
        return given === 0 && !this.ctl.canStart()
          ? `명령 0/${free.length}${wait} · 캐릭터를 클릭해 행동을 정하세요`
          : `명령 ${given}/${free.length}${wait} · 다 정했으면 전투 시작을 누르세요`;
      }
      case 'selected': {
        const busy = getUnit(battle, cmd.unitId)?.charge;
        if (busy) return `${ACTION_LABELS[busy.action.type]} 대기 중: 다음 페이즈에 실행되므로 이번 페이즈에는 명령할 수 없습니다`;
        const current = this.ctl.orders().get(cmd.unitId);
        return current ? `명령할 행동을 고르세요 (현재 명령: ${ACTION_LABELS[current.type]})` : '명령할 행동을 고르세요';
      }
      case 'targeting':
        return `${TARGET_HINT[cmd.action]} · 범위 밖을 누르면 취소`;
    }
  }

  /** One-line description of an action for this unit. */
  private describe(unit: Unit, action: ActionType): string {
    const wait = actionDelay(unit.kind, action);
    const base = this.describeEffect(unit, action);
    return wait > 0 ? `${base} · ${wait}페이즈 대기` : base;
  }

  private describeEffect(unit: Unit, action: ActionType): string {
    switch (action) {
      case 'move':
        return `인접 타일로 1칸 · 막히면 충돌 피해 ${COLLISION_DAMAGE}`;
      case 'attack': {
        const a = KINDS[unit.kind].attack!;
        return `${a.range}칸 안의 적 1명 · 피해 ${a.damage}`;
      }
      case 'cleave':
        return `고른 방향과 양옆 1칸 · 피해 ${CLEAVE_DAMAGE}`;
      case 'heal':
        return `${HEAL_RANGE}칸 안의 아군 · 체력 +${HEAL_AMOUNT}`;
      case 'mark':
        return `${MARK_RANGE}칸 안 지점의 주변 ${MARK_RADIUS}칸 적 · 다음 페이즈부터 ${MARK_PHASES}페이즈 피해 2배`;
      case 'leap':
        return `${LEAP_MIN}~${LEAP_RANGE}칸 거리로 뛰어넘기 · 막히면 옆 칸, 충돌 피해 ${COLLISION_DAMAGE}`;
    }
  }

  // --- panels --------------------------------------------------------------

  private makePanel(x: number, title: string): Phaser.GameObjects.Container {
    const bg = this.add.graphics();
    bg.fillStyle(COLORS.panel, 0.94);
    bg.fillRoundedRect(8, 0, PANEL_W - 16, PANEL_H, 10);
    bg.lineStyle(3, COLORS.brass, 1);
    bg.strokeRoundedRect(8, 0, PANEL_W - 16, PANEL_H, 10);
    for (const [rx, ry] of [[20, 12], [PANEL_W - 20, 12], [20, PANEL_H - 12], [PANEL_W - 20, PANEL_H - 12]]) {
      bg.fillStyle(COLORS.brass, 1);
      bg.fillCircle(rx, ry, 3);
    }
    const heading = this.add
      .text(PANEL_W / 2, 22, title, { fontFamily: FONT, fontSize: '18px', color: COLORS.text })
      .setOrigin(0.5, 0);
    // Swallows clicks so they don't reach the field below.
    const blocker = this.add.zone(PANEL_W / 2, PANEL_H / 2, PANEL_W - 16, PANEL_H).setInteractive();
    return this.add.container(x, PANEL_TOP, [blocker, bg, heading]).setVisible(false);
  }

  private slidePanels(open: boolean): void {
    if (open === this.panelsOpen) return;
    this.panelsOpen = open;
    const { width } = this.scale;
    const slide = (panel: Phaser.GameObjects.Container, shown: number, hidden: number) => {
      this.tweens.killTweensOf(panel);
      const blocker = panel.list[0] as Phaser.GameObjects.Zone;
      if (blocker.input) blocker.input.enabled = open;
      if (open) panel.setVisible(true);
      else this.clearActionButtons();
      this.tweens.add({
        targets: panel,
        x: open ? shown : hidden,
        duration: SLIDE_MS,
        ease: 'Sine.easeOut',
        onComplete: () => panel.setVisible(open),
      });
    };
    slide(this.leftPanel, 0, -PANEL_W);
    slide(this.rightPanel, width - PANEL_W, width);
  }

  private clearActionButtons(): void {
    for (const [name, b] of this.buttons) {
      if (name.startsWith('action-')) {
        b.root.destroy();
        this.buttons.delete(name);
      }
    }
    this.rightContent.removeAll(true);
  }

  private fillPanels(battle: BattleState, unit: Unit): void {
    this.clearActionButtons();
    this.leftContent.removeAll(true);

    // Left: basic info about the selected unit.
    const cx = PANEL_W / 2;
    const portrait = this.add.graphics({ x: cx, y: 100 });
    portrait.fillStyle(COLORS.dark, 1);
    portrait.fillCircle(0, 0, 40);
    portrait.lineStyle(2, COLORS.brass, 1);
    portrait.strokeCircle(0, 0, 40);
    const icon = drawUnitIcon(this.add.graphics({ x: cx, y: 100 }), unit.team, unit.kind).setScale(1.4);
    const name = this.add
      .text(cx, 152, unit.name, { fontFamily: FONT, fontSize: '22px', color: COLORS.lightText })
      .setOrigin(0.5, 0);
    const order = this.ctl.orders().get(unit.id);
    const now = phaseIndex(battle);
    const status = isMarked(unit, now)
      ? `피해 2배 (${markPhasesLeft(unit, now)}페이즈)`
      : unit.mark
        ? '피해 2배 (예정)'
        : '정상';
    const rows: [string, string][] = [
      ['역할', KINDS[unit.kind].role],
      ['체력', `${unit.hp} / ${unit.maxHp}`],
      ['상태', status],
      ['명령', unit.charge ? `${ACTION_LABELS[unit.charge.action.type]} 대기 중` : order ? ACTION_LABELS[order.type] : '없음'],
    ];
    const lines = rows.flatMap(([k, v], i) => [
      this.add.text(34, 200 + i * 30, k, { fontFamily: FONT, fontSize: '16px', color: COLORS.dimText }),
      this.add
        .text(PANEL_W - 34, 200 + i * 30, v, { fontFamily: FONT, fontSize: '16px', color: COLORS.lightText })
        .setOrigin(1, 0),
    ]);
    this.leftContent.add([portrait, icon, name, ...lines]);

    // Right: one button per action this unit has.
    KINDS[unit.kind].actions.forEach((action, i) => {
      const y = 78 + i * 96;
      const b = this.makeButton(`action-${action}`, cx, y, 160, 42, ACTION_LABELS[action], () => this.ctl.chooseAction(action));
      this.setEnabled(b, canChoose(battle, unit.id, action));
      const caption = this.add
        .text(cx, y + 28, this.describe(unit, action), {
          fontFamily: FONT,
          fontSize: '13px',
          color: COLORS.dimText,
          align: 'center',
          wordWrap: { width: PANEL_W - 50 },
        })
        .setOrigin(0.5, 0);
      this.rightContent.add([b.root, caption]);
    });
  }

  // --- result ----------------------------------------------------------------

  private createResultLayer(): void {
    const { width, height } = this.scale;
    // Dims the field and swallows clicks while the result is shown.
    const blocker = this.add.rectangle(width / 2, height / 2, width, height, 0x0d0907, 0.6).setName('blocker').setInteractive();
    this.resultText = this.add
      .text(width / 2, height / 2 - 40, '', { fontFamily: FONT, fontSize: '64px', color: COLORS.text })
      .setOrigin(0.5)
      .setStroke('#1b140e', 8);
    const restart = this.makeButton('restart', width / 2, height / 2 + 50, 180, 46, '다시 하기', () => this.ctl.restart());
    this.resultLayer = this.add.container(0, 0, [blocker, this.resultText, restart.root]).setDepth(100).setVisible(false);
  }

  // --- buttons -------------------------------------------------------------

  private makeButton(name: string, x: number, y: number, w: number, h: number, label: string, onClick: () => void): Button {
    const bg = this.add.graphics().setName('bg');
    const text = this.add
      .text(0, 0, label, { fontFamily: FONT, fontSize: '18px', color: COLORS.lightText })
      .setOrigin(0.5)
      .setName('label');
    const root = this.add.container(x, y, [bg, text]).setSize(w, h).setName(name);
    const button: Button = { root, enabled: true };
    const draw = (hover: boolean) => {
      bg.clear();
      bg.fillStyle(!button.enabled ? COLORS.disabled : hover ? COLORS.brass : COLORS.copper, 1);
      bg.fillRoundedRect(-w / 2, -h / 2, w, h, 8);
      bg.lineStyle(2, button.enabled ? COLORS.brass : COLORS.tileEdge, 1);
      bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 8);
      text.setAlpha(button.enabled ? 1 : 0.45);
    };
    root.setData('draw', draw);
    draw(false);
    root.setInteractive({ useHandCursor: true });
    root.on('pointerover', () => draw(true));
    root.on('pointerout', () => draw(false));
    root.on('pointerdown', () => button.enabled && onClick());
    this.buttons.set(name, button);
    return button;
  }

  private setEnabled(b: Button, enabled: boolean): void {
    b.enabled = enabled;
    (b.root.getData('draw') as (hover: boolean) => void)(false);
  }
}
