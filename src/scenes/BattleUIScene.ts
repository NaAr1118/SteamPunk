import Phaser from 'phaser';
import { ACTION_LABELS, type BattleState, type Unit, getUnit } from '../logic/battle';
import { canChoose } from '../logic/command';
import type { BattleController } from './BattleScene';
import { COLORS, FONT, drawUnitIcon } from './theme';

const PANEL_W = 220;
const PANEL_TOP = 76;
const PANEL_H = 400;
const SLIDE_MS = 300;

interface Button {
  readonly root: Phaser.GameObjects.Container;
  enabled: boolean;
}

/**
 * Screen-space UI over the battle field (not affected by the camera zoom):
 * turn counter, hint, end-turn button, the side panels of the selected unit,
 * and the "행동 시작" button while picking a target.
 */
export class BattleUIScene extends Phaser.Scene {
  private ctl!: BattleController;
  private turnText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private leftPanel!: Phaser.GameObjects.Container;
  private rightPanel!: Phaser.GameObjects.Container;
  private leftContent!: Phaser.GameObjects.Container;
  private rightContent!: Phaser.GameObjects.Container;
  private panelsOpen = false;
  private buttons = new Map<string, Button>();
  private confirmButton!: Button;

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
    this.hintText = this.add
      .text(width / 2, 30, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.dimText })
      .setOrigin(0.5)
      .setStroke('#1b140e', 4);
    this.makeButton('end-turn', width - 90, 34, 140, 40, '턴 종료', () => this.ctl.endTurn());

    this.leftPanel = this.makePanel(-PANEL_W, '캐릭터 정보');
    this.leftContent = this.add.container(0, 0);
    this.leftPanel.add(this.leftContent);
    this.rightPanel = this.makePanel(width, '행동');
    this.rightContent = this.add.container(0, 0);
    this.rightPanel.add(this.rightContent);

    this.confirmButton = this.makeButton('confirm', width - 100, height - 30, 160, 40, '행동 시작', () => this.ctl.confirm());

    this.ctl.attach(this);
  }

  /** Redraws everything from the controller's battle and command state. */
  render(): void {
    const battle = this.ctl.battle();
    const cmd = this.ctl.command();
    const unit = cmd.phase === 'idle' ? undefined : getUnit(battle, cmd.unitId);

    this.turnText.setText(`턴 ${battle.turn}`);
    this.hintText.setText(this.hint(battle));

    if (cmd.phase === 'selected' && unit) this.fillPanels(battle, unit);
    this.slidePanels(cmd.phase === 'selected');

    this.confirmButton.root.setVisible(cmd.phase === 'targeting');
    this.setEnabled(this.confirmButton, cmd.phase === 'targeting' && cmd.target !== null);
  }

  /** Screen position and state of a named button, for tests. */
  buttonInfo(name: string): { x: number; y: number; enabled: boolean } | null {
    const b = this.buttons.get(name);
    if (!b || !b.root.visible || !b.root.active) return null;
    const m = b.root.getWorldTransformMatrix();
    return { x: m.tx, y: m.ty, enabled: b.enabled };
  }

  isSettled(): boolean {
    return !this.tweens.isTweening(this.leftPanel) && !this.tweens.isTweening(this.rightPanel);
  }

  private hint(battle: BattleState): string {
    const cmd = this.ctl.command();
    switch (cmd.phase) {
      case 'idle': {
        const ready = battle.units.some((u) => u.team === 'player' && !u.hasActed);
        return ready ? '캐릭터를 클릭해 선택하세요' : '모든 캐릭터가 행동했습니다. 턴을 종료하세요';
      }
      case 'selected': {
        const u = getUnit(battle, cmd.unitId);
        return u?.hasActed ? `${u.name}은(는) 이번 턴에 이미 행동했습니다` : '명령할 행동을 고르세요';
      }
      case 'targeting': {
        const label = ACTION_LABELS[cmd.action];
        return cmd.target
          ? `${label} 대상을 골랐습니다. 행동 시작을 누르세요`
          : `${label}: 범위 안의 타일을 고르세요 (범위 밖을 누르면 취소)`;
      }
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
    const icon = drawUnitIcon(this.add.graphics({ x: cx, y: 100 })).setScale(1.4);
    const name = this.add
      .text(cx, 152, unit.name, { fontFamily: FONT, fontSize: '22px', color: COLORS.lightText })
      .setOrigin(0.5, 0);
    const rows: [string, string][] = [
      ['소속', unit.team === 'player' ? '아군' : '적군'],
      ['상태', unit.hasActed ? '행동 완료' : '행동 가능'],
      ['위치', `${unit.pos.q}, ${unit.pos.r}`],
    ];
    const lines = rows.flatMap(([k, v], i) => [
      this.add.text(34, 200 + i * 30, k, { fontFamily: FONT, fontSize: '16px', color: COLORS.dimText }),
      this.add
        .text(PANEL_W - 34, 200 + i * 30, v, { fontFamily: FONT, fontSize: '16px', color: COLORS.lightText })
        .setOrigin(1, 0),
    ]);
    this.leftContent.add([portrait, icon, name, ...lines]);

    // Right: one button per action this unit has.
    unit.actions.forEach((action, i) => {
      const b = this.makeButton(`action-${action}`, cx, 80 + i * 56, 160, 44, ACTION_LABELS[action], () =>
        this.ctl.chooseAction(action),
      );
      this.setEnabled(b, canChoose(battle, unit.id, action));
      this.rightContent.add(b.root);
    });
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
