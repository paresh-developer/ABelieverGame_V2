import type { Vector3 } from "@babylonjs/core";
import { AdvancedDynamicTexture, Control, Ellipse, Image, Rectangle, TextBlock } from "@babylonjs/gui";
import { INNER, MARKET, OUTER, POI, RING, ROAD_W, TEMPLE, WALK_W, WORLD } from "../world/layout";
import { buildSamples } from "../world/River";

const PX = 3; // map pixels per metre
const SIZE = 230; // frame size in GUI (ideal) pixels

/**
 * Cheap 2D minimap: the town is painted once onto a canvas, then scrolled under a fixed frame.
 * North is up. Costs almost nothing compared with a second 3D camera.
 */
export class Minimap {
  private frame: Rectangle;
  private map: Image;
  private arrow: Image;
  private markers: Ellipse[] = [];
  private points: Vector3[] = [];

  private touch = false;
  private ui!: AdvancedDynamicTexture;

  /** Phones: the bottom-right corner belongs to the thumb buttons, so the map sits top-right under pause. */
  setTouchLayout(touch: boolean) {
    this.touch = touch;
    this.frame.verticalAlignment = touch ? Control.VERTICAL_ALIGNMENT_TOP : Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.placeTop();
    this.frame.scaleX = this.frame.scaleY = touch ? 0.78 : 1;
    this.frame.transformCenterX = 1;
    this.frame.transformCenterY = touch ? 0 : 1;
  }

  /**
   * The pause and ledger buttons are HTML, sized in CSS pixels (they end 54 px down), while GUI
   * pixels scale with the screen (see Hud: idealWidth / idealHeight): convert, so on any phone the
   * map still starts below them.
   */
  private placeTop() {
    if (!this.touch) {
      this.frame.top = "-16px";
      return;
    }
    const cv = this.ui?.getScene()?.getEngine().getRenderingCanvas();
    const ui = this.ui;
    // GUI pixels scale by the smaller of width / idealWidth and height / idealHeight (Hud)
    const k =
      cv && ui
        ? Math.min(ui.idealWidth ? cv.clientWidth / ui.idealWidth : Infinity, cv.clientHeight / (ui.idealHeight || 900))
        : 1;
    this.frame.top = `${Math.ceil(62 / k)}px`;
  }

  constructor(ui: AdvancedDynamicTexture, touch = false) {
    this.frame = new Rectangle("minimap");
    this.frame.width = `${SIZE}px`;
    this.frame.height = `${SIZE}px`;
    this.frame.thickness = 3;
    this.frame.color = "#f39c12";
    this.frame.background = "#b39a76";
    this.frame.cornerRadius = 8;
    this.frame.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.frame.left = "-16px";
    this.ui = ui;
    this.setTouchLayout(touch);
    ui.getScene()?.getEngine().onResizeObservable.add(() => this.placeTop());
    ui.addControl(this.frame);

    this.map = new Image("mapImg", Minimap.paint());
    const full = 2 * WORLD * PX;
    this.map.width = `${full}px`;
    this.map.height = `${full}px`;
    this.frame.addControl(this.map);

    this.arrow = new Image("me", Minimap.pointer());
    this.arrow.width = "58px";
    this.arrow.height = "58px";
    this.frame.addControl(this.arrow);

    const n = new TextBlock("north", "N");
    n.color = "#fff3dc";
    n.fontSize = 14;
    n.fontWeight = "bold";
    n.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    n.top = "3px";
    n.outlineColor = "#000";
    n.outlineWidth = 2;
    this.frame.addControl(n);
  }

  /**
   * Arjun's marker: a navigation pointer with a sharp tip and a notched tail, so the front is
   * unmistakable, and a soft cone ahead of it showing which way he is facing. Points up (north)
   * at yaw 0; the control is rotated by the yaw.
   */
  private static pointer() {
    const S = 92;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d")!;
    const cx = S / 2;
    const cy = S / 2;
    // facing cone
    const cone = g.createRadialGradient(cx, cy, 4, cx, cy, S / 2);
    cone.addColorStop(0, "rgba(0,229,255,0.55)");
    cone.addColorStop(1, "rgba(0,229,255,0)");
    g.fillStyle = cone;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, S / 2, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
    g.closePath();
    g.fill();
    // the pointer: tip up, notched tail
    const shape = () => {
      g.beginPath();
      g.moveTo(cx, cy - 20);
      g.lineTo(cx + 13, cy + 16);
      g.lineTo(cx, cy + 8);
      g.lineTo(cx - 13, cy + 16);
      g.closePath();
    };
    g.lineJoin = "round";
    shape();
    g.lineWidth = 7;
    g.strokeStyle = "#00303d";
    g.stroke();
    g.lineWidth = 3.5;
    g.strokeStyle = "#ffffff";
    g.stroke();
    const fill = g.createLinearGradient(cx, cy - 20, cx, cy + 16);
    fill.addColorStop(0, "#5ff4ff");
    fill.addColorStop(1, "#0096b4");
    g.fillStyle = fill;
    g.fill();
    return c.toDataURL("image/png");
  }

  setMarkers(points: Vector3[]) {
    for (const m of this.markers) this.frame.removeControl(m);
    this.markers = points.map(() => {
      const e = new Ellipse();
      e.width = "16px";
      e.height = "16px";
      e.thickness = 2;
      e.color = "#fff";
      e.background = "#ff9800";
      this.frame.addControl(e);
      return e;
    });
    this.points = points.map((p) => p.clone());
  }

  update(me: Vector3, yaw: number) {
    this.map.left = `${-me.x * PX}px`;
    this.map.top = `${me.z * PX}px`;
    this.arrow.rotation = yaw;
    const lim = SIZE / 2 - 10;
    this.points.forEach((p, i) => {
      let x = (p.x - me.x) * PX;
      let y = -(p.z - me.z) * PX;
      const m = Math.max(Math.abs(x), Math.abs(y));
      if (m > lim) {
        x = (x / m) * lim;
        y = (y / m) * lim;
      }
      this.markers[i].left = `${x}px`;
      this.markers[i].top = `${y}px`;
    });
  }

  /** Paint the static town map once. */
  private static paint(): string {
    const S = 2 * WORLD * PX;
    const c = document.createElement("canvas");
    c.width = S;
    c.height = S;
    const g = c.getContext("2d")!;
    const X = (x: number) => S / 2 + x * PX;
    const Z = (z: number) => S / 2 - z * PX;
    const rect = (x0: number, z0: number, x1: number, z1: number, col: string) => {
      g.fillStyle = col;
      g.fillRect(X(Math.min(x0, x1)), Z(Math.max(z0, z1)), Math.abs(x1 - x0) * PX, Math.abs(z1 - z0) * PX);
    };
    g.fillStyle = "#b39a76";
    g.fillRect(0, 0, S, S);
    // outer building blocks
    rect(-WORLD, OUTER + WALK_W, WORLD, WORLD, "#c99a8c");
    rect(-WORLD, -(OUTER + WALK_W), -(OUTER + WALK_W), OUTER + WALK_W, "#c99a8c");
    rect(OUTER + WALK_W, -(OUTER + WALK_W), WORLD, OUTER + WALK_W, "#c99a8c");
    rect(-WORLD, -WORLD, -22, -(OUTER + WALK_W), "#c99a8c");
    rect(22, -WORLD, WORLD, -(OUTER + WALK_W), "#c99a8c");
    rect(-19, -98, -11, -57, "#d9b38c");
    rect(11, -98, 19, -57, "#d9b38c");
    // sidewalks + roads
    const h = ROAD_W / 2;
    rect(-OUTER - WALK_W, -OUTER - WALK_W, OUTER + WALK_W, OUTER + WALK_W, "#a79d8c");
    rect(-RING - h, -RING - h, RING + h, RING + h, "#3b3a3c");
    rect(-INNER, -INNER, INNER, INNER, "#a79d8c");
    rect(-INNER + WALK_W, -INNER + WALK_W, INNER - WALK_W, INNER - WALK_W, "#c9b48f");
    rect(-MARKET.halfW - WALK_W, MARKET.zEnd, MARKET.halfW + WALK_W, -OUTER, "#a79d8c");
    rect(-MARKET.halfW, MARKET.zEnd, MARKET.halfW, -RING, "#3b3a3c");
    // park + homes
    rect(-42, -40, -26, 40, "#7d9a45");
    rect(29, -43, 41, 41, "#e3c7a8");
    // Ratna stream
    g.fillStyle = "#4aa3c7";
    for (const sm of buildSamples(1)) {
      g.beginPath();
      g.arc(X(sm.p.x), Z(sm.p.z), sm.w * PX, 0, Math.PI * 2);
      g.fill();
    }
    // temple compound
    const C = TEMPLE.compound;
    rect(C.x0, C.z0, C.x1, C.z1, "#e9dcc3");
    g.strokeStyle = "#e67e22";
    g.lineWidth = 3;
    g.strokeRect(X(C.x0), Z(C.z1), (C.x1 - C.x0) * PX, (C.z1 - C.z0) * PX);
    const P = TEMPLE.platform;
    rect(P.x0, P.z0, P.x1, P.z1, "#d9a86c");
    g.fillStyle = "#b03a2e";
    g.font = `bold ${8 * PX}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("ॐ", X(0), Z(18.5));
    // peepal
    g.fillStyle = "#4f7d2c";
    g.beginPath();
    g.arc(X(POI.peepal.x), Z(POI.peepal.z), 4 * PX, 0, Math.PI * 2);
    g.fill();
    // labels
    g.fillStyle = "#fff3dc";
    g.font = `bold ${3.2 * PX}px "Segoe UI", sans-serif`;
    g.fillText("BAZAAR", X(0), Z(-78));
    g.fillText("PARK", X(-34), Z(0));
    return c.toDataURL();
  }
}
