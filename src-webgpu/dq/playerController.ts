import * as THREE from "three/webgpu";
import type { GroundSampler } from "../jungle/contracts";

const WALK_SPEED = 4.5;
const SPRINT_SPEED = 7.2;
const GRAVITY = 9.81;
const JUMP_HEIGHT = 1.2;
const EYE_HEIGHT = 1.62;
const MAX_CAMERA_DISTANCE = 9;
const CAMERA_CLEARANCE = 0.4;
const CAMERA_STEP = 0.5;
const PITCH_LIMIT = 85 * Math.PI / 180;

export interface DqPlayerState {
  grounded: boolean;
  speed: number;
  firstPerson: boolean;
  orbitDistance: number;
}

/**
 * Playable lab adapter for DQ's camera/movement contract. It preserves DQ's
 * movement constants, camera-relative WASD, drag look, continuous first/third
 * person zoom, jumping, and terrain spring arm while replacing Rapier and the
 * island heightfield with the demo's GroundSampler seam.
 */
export class DqLabPlayer {
  readonly root = new THREE.Group();
  readonly state: DqPlayerState = {
    grounded: true,
    speed: 0,
    firstPerson: true,
    orbitDistance: 0,
  };

  private readonly keys = new Set<string>();
  private readonly direction = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, "YXZ");
  private yaw = 0;
  private pitch = 0;
  private desiredDistance = 0;
  private smoothDistance = 0;
  private collisionDistance = 0;
  private verticalVelocity = 0;
  private dragButton: number | null = null;
  private dragDistance = 0;
  private dragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly canvas: HTMLCanvasElement,
    private readonly ground: GroundSampler,
    spawn: THREE.Vector3,
    lookAt: THREE.Vector3,
  ) {
    this.root.name = "dq-lab-player";
    this.root.position.copy(spawn);
    this.root.position.y = ground.heightAt(spawn.x, spawn.z);
    const dx = lookAt.x - spawn.x;
    const dz = lookAt.z - spawn.z;
    this.yaw = Math.atan2(-dx, -dz);
    this.buildAvatarProxy();
    this.attach();
    this.updateCamera(1 / 60, true);
  }

  update(deltaSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, deltaSeconds));
    this.camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    if (this.forward.lengthSq() < 1e-6) this.forward.set(0, 0, -1);
    this.forward.normalize();
    this.right.crossVectors(this.forward, THREE.Object3D.DEFAULT_UP).normalize();

    const forwardInput = Number(this.keys.has("KeyW")) - Number(this.keys.has("KeyS"));
    const sideInput = Number(this.keys.has("KeyD")) - Number(this.keys.has("KeyA"));
    this.direction.set(0, 0, 0)
      .addScaledVector(this.forward, forwardInput)
      .addScaledVector(this.right, sideInput);

    const moving = this.direction.lengthSq() > 0;
    const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")
      ? SPRINT_SPEED
      : WALK_SPEED;
    this.state.speed = moving ? speed : 0;
    if (moving) {
      this.direction.normalize();
      this.root.position.addScaledVector(this.direction, speed * dt);
    }

    const groundY = this.ground.heightAt(this.root.position.x, this.root.position.z);
    if (this.state.grounded && this.keys.has("Space")) {
      this.verticalVelocity = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
      this.state.grounded = false;
      this.keys.delete("Space");
    }
    this.verticalVelocity -= GRAVITY * dt;
    this.root.position.y += this.verticalVelocity * dt;
    if (this.root.position.y <= groundY) {
      this.root.position.y = groundY;
      this.verticalVelocity = 0;
      this.state.grounded = true;
    }

    this.updateCamera(dt, false);
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.canvas.removeEventListener("mousedown", this.onMouseDown);
    document.removeEventListener("mouseup", this.onMouseUp);
    document.removeEventListener("mousemove", this.onMouseMove);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
  }

  private buildAvatarProxy(): void {
    const material = new THREE.MeshStandardMaterial({
      color: 0x506e42,
      roughness: 0.9,
      metalness: 0,
    });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.95, 5, 8), material);
    body.name = "dq-avatar-proxy";
    body.position.y = 0.78;
    body.castShadow = true;
    body.receiveShadow = true;
    this.root.add(body);
  }

  private attach(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.canvas.addEventListener("mousedown", this.onMouseDown);
    document.addEventListener("mouseup", this.onMouseUp);
    document.addEventListener("mousemove", this.onMouseMove);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
  }

  private updateCamera(dt: number, snap: boolean): void {
    this.pivot.copy(this.root.position);
    this.pivot.y += EYE_HEIGHT;
    const zoomEase = snap ? 1 : 1 - Math.exp(-12 * dt);
    this.smoothDistance += (this.desiredDistance - this.smoothDistance) * zoomEase;

    this.euler.set(this.pitch, this.yaw, 0);
    this.camera.quaternion.setFromEuler(this.euler);
    this.camera.getWorldDirection(this.forward);
    const boom = this.clampBoom(dt, snap);
    this.camera.position.copy(this.pivot).addScaledVector(this.forward, -boom);
    this.state.orbitDistance = boom;
    this.state.firstPerson = boom < 0.24;
    this.root.visible = !this.state.firstPerson;
  }

  private clampBoom(dt: number, snap: boolean): number {
    const desired = this.smoothDistance;
    let limit = desired;
    if (desired > 0.05) {
      const steps = Math.max(1, Math.ceil(desired / CAMERA_STEP));
      let previousGap = this.pivot.y
        - this.ground.heightAt(this.pivot.x, this.pivot.z)
        - CAMERA_CLEARANCE;
      for (let index = 1; index <= steps; index++) {
        const distance = index / steps * desired;
        const x = this.pivot.x - this.forward.x * distance;
        const y = this.pivot.y - this.forward.y * distance;
        const z = this.pivot.z - this.forward.z * distance;
        const gap = y - this.ground.heightAt(x, z) - CAMERA_CLEARANCE;
        if (gap < 0) {
          const previousDistance = (index - 1) / steps * desired;
          limit = previousDistance
            + previousGap / (previousGap - gap) * (distance - previousDistance);
          break;
        }
        previousGap = gap;
      }
    }
    if (snap || limit <= this.collisionDistance) this.collisionDistance = Math.max(0, limit);
    else this.collisionDistance += (limit - this.collisionDistance) * (1 - Math.exp(-6 * dt));
    return this.collisionDistance;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === "Space") event.preventDefault();
    this.keys.add(event.code);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
  };

  private onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 && event.button !== 2) return;
    this.dragButton = event.button;
    this.dragDistance = 0;
    this.dragging = false;
    this.lastMouseX = event.clientX;
    this.lastMouseY = event.clientY;
  };

  private onMouseUp = (event: MouseEvent): void => {
    if (event.button !== this.dragButton) return;
    this.dragButton = null;
    this.dragging = false;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  };

  private onMouseMove = (event: MouseEvent): void => {
    const locked = document.pointerLockElement === this.canvas;
    const dx = locked ? event.movementX : event.clientX - this.lastMouseX;
    const dy = locked ? event.movementY : event.clientY - this.lastMouseY;
    if (!locked) {
      this.lastMouseX = event.clientX;
      this.lastMouseY = event.clientY;
    }
    if (this.dragButton === null) return;
    if (!this.dragging) {
      this.dragDistance += Math.abs(dx) + Math.abs(dy);
      if (this.dragDistance < 6) return;
      this.dragging = true;
      if (!locked) void this.canvas.requestPointerLock().catch(() => undefined);
      return;
    }
    this.yaw -= dx * 0.0025;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - dy * 0.0025));
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.desiredDistance = Math.max(
      0,
      Math.min(MAX_CAMERA_DISTANCE, this.desiredDistance + event.deltaY * 0.0135),
    );
  };

  private onContextMenu = (event: Event): void => {
    event.preventDefault();
  };
}
