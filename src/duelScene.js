import * as THREE from 'three';
import { getCardFrontTexture, getCardBackTexture, getBattlefieldTexture } from './cardTexture.js';
import { CARDS, CIVILIZATIONS } from '../shared/cards.js';

const CARD_W = 1.42;
const CARD_H = 0.035;
const CARD_D = 2.0;

export class DuelScene {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks; // { onHoverCard, onClickCard, onClickAttackPlayer }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060913');
    this.scene.fog = new THREE.FogExp2('#060913', 0.018);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 120);
    this.camera.position.set(0, 18.8, 18.8);
    this.camera.lookAt(0, 0, 1.0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(-99, -99);
    this._cardRaycastTargets = [];
    this._hoverRaycastDirty = true;

    this.cardMeshes = new Map(); // uid -> { mesh, targetPos, targetQuat, targetScale, data, zone, isMine }
    this.flyingCards = [];
    this.deckStacks = { me: null, opp: null };
    this.vfxRings = [];
    this.hoveredUid = null;
    this.selectedUid = null;
    this.highlightedUids = new Set();
    this.state = null;

    // Drag & Drop state
    this.dragState = null;
    this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.6);
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.35);
    this.dragWorldPos = new THREE.Vector3();
    this.suppressNextClick = false;
    this.dropHighlights = { mana: null, battle: null, oppShields: null };
    this.attackLine = null;

    this._setupLights();
    this._setupArena();
    this._setupParticles();
    this._bindEvents();

    this.clock = new THREE.Clock();
    this._tempTarget = new THREE.Vector3();
    this._tempScale = new THREE.Vector3();
    this._dragScale = new THREE.Vector3(1.15, 1.15, 1.15);
    this._dragQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, 0, 0));
    this._isDisposed = false;
    this._paused = false;
    this._onVisibilityChange = () => {
      cancelAnimationFrame(this._raf);
      if (!document.hidden && !this._isDisposed && !this._paused) {
        this.clock.start();
        this._hoverRaycastDirty = true;
        this._animate();
      }
    };
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this._animate();
  }

  _setupLights() {
    const ambient = new THREE.AmbientLight(0xcbd5e1, 1.15);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.8);
    keyLight.position.set(4, 18, 9);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 40;
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    this.scene.add(keyLight);

    const rimCyan = new THREE.PointLight(0x38bdf8, 18, 30);
    rimCyan.position.set(-10, 5, -6);
    this.scene.add(rimCyan);

    const rimAmber = new THREE.PointLight(0xf59e0b, 16, 30);
    rimAmber.position.set(10, 5, 6);
    this.scene.add(rimAmber);
  }

  _setupArena() {
    // Tabletop base (compact battlefield with wide center gap)
    const tableGeo = new THREE.BoxGeometry(23, 0.5, 20.5);
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x090d1a,
      roughness: 0.7,
      metalness: 0.3
    });
    const topMat = new THREE.MeshStandardMaterial({
      map: getBattlefieldTexture(),
      roughness: 0.65,
      metalness: 0.2
    });
    const table = new THREE.Mesh(tableGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    table.position.y = -0.26;
    table.receiveShadow = true;
    this.scene.add(table);

    // Zone outlines helper
    const addZoneOutline = (x, z, w, d, color) => {
      const geo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, d));
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 });
      const line = new THREE.LineSegments(geo, mat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(x, 0.008, z);
      this.scene.add(line);
    };

    // Player (Bottom) Zones
    addZoneOutline(0, 2.7, 12, 2.2, 0x38bdf8);   // Battle
    addZoneOutline(0, 4.9, 9.5, 1.9, 0xf59e0b);  // Shields
    addZoneOutline(0, 7.0, 11.5, 1.9, 0x22c55e); // Mana
    addZoneOutline(7.6, 4.9, 1.7, 2.2, 0x94a3b8); // Deck
    addZoneOutline(7.6, 2.7, 1.7, 2.2, 0xa855f7); // Graveyard

    // Drag & Drop glowing zone pads
    const makeDropPad = (x, z, w, d, color) => {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.015, z);
      this.scene.add(mesh);
      return mesh;
    };
    this.dropHighlights.battle = makeDropPad(0, 2.7, 12, 2.2, 0x38bdf8);
    this.dropHighlights.mana = makeDropPad(0, 7.0, 11.5, 1.9, 0x22c55e);
    this.dropHighlights.oppShields = makeDropPad(0, -4.9, 10, 2.1, 0xef4444);

    // 3D Attack Targeting Line
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.35, 0),
      new THREE.Vector3(0, 0.35, 0)
    ]);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.95 });
    this.attackLine = new THREE.Line(lineGeo, lineMat);
    this.attackLine.visible = false;
    this.scene.add(this.attackLine);

    // Opponent (Top) Zones
    addZoneOutline(0, -2.7, 12, 2.2, 0xef4444);  // Battle
    addZoneOutline(0, -4.9, 9.5, 1.9, 0xf59e0b);  // Shields
    addZoneOutline(0, -7.0, 11.5, 1.9, 0x22c55e); // Mana
    addZoneOutline(-7.6, -4.9, 1.7, 2.2, 0x94a3b8); // Deck
    addZoneOutline(-7.6, -2.7, 1.7, 2.2, 0xa855f7); // Graveyard

    // Clickable Opponent Attack Target Pad (when attacking player)
    const targetPadGeo = new THREE.RingGeometry(0.85, 1.15, 32);
    const targetPadMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0
    });
    this.oppAttackPad = new THREE.Mesh(targetPadGeo, targetPadMat);
    this.oppAttackPad.rotation.x = -Math.PI / 2;
    this.oppAttackPad.position.set(0, 0.03, -4.9);
    this.oppAttackPad.userData = { isAttackPlayerTarget: true };
    this.scene.add(this.oppAttackPad);

    // Deck 3D stacks
    const deckGeo = new THREE.BoxGeometry(CARD_W * 0.9, 0.42, CARD_D * 0.9);
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
    const backMat = new THREE.MeshStandardMaterial({ map: getCardBackTexture(), roughness: 0.4 });
    const deckMats = [edgeMat, edgeMat, backMat, edgeMat, edgeMat, edgeMat];

    this.deckStacks.me = new THREE.Mesh(deckGeo, deckMats);
    this.deckStacks.me.position.set(7.6, 0.21, 4.9);
    this.deckStacks.me.castShadow = true;
    this.scene.add(this.deckStacks.me);

    this.deckStacks.opp = new THREE.Mesh(deckGeo, deckMats);
    this.deckStacks.opp.position.set(-7.6, 0.21, -4.9);
    this.deckStacks.opp.castShadow = true;
    this.scene.add(this.deckStacks.opp);
  }

  _setupParticles() {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 28;
      positions[i * 3 + 1] = Math.random() * 8 + 0.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 20;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x38bdf8,
      size: 0.09,
      transparent: true,
      opacity: 0.45
    });
    this.particles = new THREE.Points(geo, mat);
    this.scene.add(this.particles);
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);

    this._onPointerDown = (e) => {
      if (e.button !== 0) return;
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._hoverRaycastDirty = true;

      if (this.callbacks.canDragHand && !this.callbacks.canDragHand()) return;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this._cardRaycastTargets, false);
      if (hits.length > 0) {
        const uid = hits[0].object.userData.uid;
        const entry = this.cardMeshes.get(uid);
        if (entry && entry.isMine && entry.zone === 'hand') {
          this.dragState = {
            mode: 'hand',
            uid,
            entry,
            startX: e.clientX,
            startY: e.clientY,
            isDragging: false,
            dropZone: null
          };
        } else if (
          entry &&
          entry.isMine &&
          entry.zone === 'battle' &&
          !entry.data.tapped &&
          !entry.data.summoningSickness
        ) {
          this.dragState = {
            mode: 'attack',
            uid,
            entry,
            startX: e.clientX,
            startY: e.clientY,
            isDragging: false,
            attackTarget: null
          };
        }
      }
    };
    dom.addEventListener('pointerdown', this._onPointerDown);

    this._onPointerMove = (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._hoverRaycastDirty = true;

      if (this.dragState) {
        const dx = e.clientX - this.dragState.startX;
        const dy = e.clientY - this.dragState.startY;
        if (!this.dragState.isDragging && Math.hypot(dx, dy) > 8) {
          this.dragState.isDragging = true;
          dom.style.cursor = 'grabbing';
        }
        if (this.dragState.isDragging) {
          this.raycaster.setFromCamera(this.pointer, this.camera);

          if (this.dragState.mode === 'hand') {
            if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragWorldPos)) {
              const { x, z } = this.dragWorldPos;
              let zone = null;
              if (z >= 5.9 && z <= 8.8 && Math.abs(x) <= 6.5) {
                zone = 'mana';
              } else if (z >= 0.6 && z < 5.9 && Math.abs(x) <= 6.8) {
                zone = 'battle';
              }
              if (zone !== this.dragState.dropZone) {
                this.dragState.dropZone = zone;
                this.callbacks.onDragZoneChange?.(zone, this.dragState.entry);
              }
              this.dropHighlights.mana.material.opacity = zone === 'mana' ? 0.28 : 0.1;
              this.dropHighlights.battle.material.opacity = zone === 'battle' ? 0.28 : 0.1;
            }
          } else if (this.dragState.mode === 'attack') {
            if (this.raycaster.ray.intersectPlane(this.boardPlane, this.dragWorldPos)) {
              const startPos = this.dragState.entry.mesh.position;
              const posAttr = this.attackLine.geometry.attributes.position;
              posAttr.setXYZ(0, startPos.x, 0.35, startPos.z);
              posAttr.setXYZ(1, this.dragWorldPos.x, 0.35, this.dragWorldPos.z);
              posAttr.needsUpdate = true;
              this.attackLine.visible = true;

              // Check if hovering a tapped enemy creature or opponent shield zone
              const hits = this.raycaster.intersectObjects(this._cardRaycastTargets, false);
              let nextTarget = null;

              if (hits.length > 0) {
                const hitEntry = this.cardMeshes.get(hits[0].object.userData.uid);
                if (hitEntry && !hitEntry.isMine && hitEntry.zone === 'battle' && hitEntry.data.tapped) {
                  nextTarget = { type: 'creature', uid: hitEntry.data.uid, entry: hitEntry };
                } else if (hitEntry && !hitEntry.isMine && hitEntry.zone === 'shields') {
                  nextTarget = { type: 'player', uid: null, entry: null };
                }
              }

              if (!nextTarget) {
                const { x, z } = this.dragWorldPos;
                if (z <= -3.5 && z >= -6.4 && Math.abs(x) <= 6.2) {
                  nextTarget = { type: 'player', uid: null, entry: null };
                }
              }

              this.dragState.attackTarget = nextTarget;
              this.dropHighlights.oppShields.material.opacity = nextTarget?.type === 'player' ? 0.32 : 0.12;
              this.oppAttackPad.material.opacity = nextTarget?.type === 'player' ? 0.9 : 0.45;
              this.callbacks.onDragAttackChange?.(nextTarget, this.dragState.entry);
            }
          }
        }
      }
    };
    dom.addEventListener('pointermove', this._onPointerMove);

    this._onPointerUp = () => {
      if (!this.dragState) return;
      const { mode, isDragging, entry, dropZone, attackTarget } = this.dragState;
      this.dragState = null;
      dom.style.cursor = 'default';
      this.dropHighlights.mana.material.opacity = 0;
      this.dropHighlights.battle.material.opacity = 0;
      this.dropHighlights.oppShields.material.opacity = 0;
      this.oppAttackPad.material.opacity = 0;
      this.attackLine.visible = false;
      this.callbacks.onDragZoneChange?.(null, null);
      this.callbacks.onDragAttackChange?.(null, null);

      if (isDragging) {
        this.suppressNextClick = true;
        if (mode === 'hand' && dropZone && this.callbacks.onDropHandCard) {
          this.callbacks.onDropHandCard(entry, dropZone);
        } else if (mode === 'attack' && attackTarget && this.callbacks.onDropAttack) {
          this.callbacks.onDropAttack(entry, attackTarget.type, attackTarget.uid);
        }
      }
    };
    window.addEventListener('pointerup', this._onPointerUp);

    this._onClick = (e) => {
      if (this.suppressNextClick) {
        this.suppressNextClick = false;
        return;
      }
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._hoverRaycastDirty = true;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this._cardRaycastTargets, false);

      if (hits.length > 0) {
        const uid = hits[0].object.userData.uid;
        const entry = this.cardMeshes.get(uid);
        if (entry && this.callbacks.onClickCard) {
          this.callbacks.onClickCard(entry);
          return;
        }
      }

      // Check attack player pad
      if (this.oppAttackPad.material.opacity > 0.05) {
        const padHit = this.raycaster.intersectObject(this.oppAttackPad, false);
        if (padHit.length > 0 && this.callbacks.onClickAttackPlayer) {
          this.callbacks.onClickAttackPlayer();
        }
      }
    };
    dom.addEventListener('click', this._onClick);
  }

  spawnVfxRing(x, z, color = 0xf59e0b) {
    const geo = new THREE.RingGeometry(0.3, 0.55, 32);
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    const ring = new THREE.Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.12, z);
    this.scene.add(ring);
    this.vfxRings.push({ mesh: ring, age: 0 });
  }

  _createCardMesh(cardData) {
    const geo = new THREE.BoxGeometry(CARD_W, CARD_H, CARD_D);
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
    const frontTex = cardData.hidden ? getCardBackTexture() : getCardFrontTexture(cardData.cardId);
    const backTex = getCardBackTexture();

    const frontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.35, metalness: 0.1 });
    const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.45 });

    // BoxGeometry face order: +x, -x, +y (top), -y (bottom), +z, -z
    const mats = [edgeMat, edgeMat, frontMat, backMat, edgeMat, edgeMat];
    const mesh = new THREE.Mesh(geo, mats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { uid: cardData.uid };
    mesh.position.set(0, 2.5, 0);
    this.scene.add(mesh);
    return mesh;
  }

  _getDeckPosition(isMine) {
    const deck = isMine ? this.deckStacks.me : this.deckStacks.opp;
    return new THREE.Vector3(
      deck.position.x,
      deck.position.y + 0.21 * deck.scale.y + 0.04,
      deck.position.z
    );
  }

  _queueCardToDeck(uid, entry) {
    this.cardMeshes.delete(uid);
    this.flyingCards.push({
      mesh: entry.mesh,
      targetPos: this._getDeckPosition(entry.isMine),
      targetQuat: new THREE.Quaternion(),
      targetScale: new THREE.Vector3(0.15, 0.15, 0.15),
      startPos: entry.mesh.position.clone(),
      startQuat: entry.mesh.quaternion.clone(),
      startScale: entry.mesh.scale.clone(),
      elapsed: 0,
      delay: this.flyingCards.length * 0.1,
      duration: 0.8
    });
  }

  _startCardMotion(entry, duration, delay = 0) {
    entry.motion = {
      startPos: entry.mesh.position.clone(),
      startQuat: entry.mesh.quaternion.clone(),
      startScale: entry.mesh.scale.clone(),
      elapsed: 0,
      delay,
      duration
    };
  }

  _disposeCardMesh(mesh) {
    mesh.geometry.dispose();
    for (const material of mesh.material) material.dispose();
  }

  _updateCardTextureIfRevealed(entry, cardData) {
    if (!cardData.hidden && entry.wasHidden) {
      entry.mesh.material[2].map = getCardFrontTexture(cardData.cardId);
      entry.mesh.material[2].needsUpdate = true;
      entry.wasHidden = false;
    }
  }

  getDeckScreenPosition() {
    const deck = this.deckStacks.me;
    const point = new THREE.Vector3(
      deck.position.x + CARD_W * 0.45 + 0.2,
      deck.position.y + deck.scale.y * 0.21,
      deck.position.z
    ).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((point.x + 1) * rect.width) / 2,
      y: rect.top + ((1 - point.y) * rect.height) / 2
    };
  }

  getCardScreenBounds(uid) {
    const entry = this.cardMeshes.get(uid);
    if (!entry) return null;

    entry.mesh.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const corners = [
      [-CARD_W / 2, CARD_H / 2, -CARD_D / 2],
      [CARD_W / 2, CARD_H / 2, -CARD_D / 2],
      [-CARD_W / 2, CARD_H / 2, CARD_D / 2],
      [CARD_W / 2, CARD_H / 2, CARD_D / 2]
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    for (const corner of corners) {
      const point = entry.mesh.localToWorld(new THREE.Vector3(...corner)).project(this.camera);
      const x = rect.left + (point.x + 1) * rect.width / 2;
      const y = rect.top + (1 - point.y) * rect.height / 2;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
    }
    return { x: (minX + maxX) / 2, top: minY };
  }

  setSelection(selectedUid, highlightedUids = [], showAttackPad = false) {
    this.selectedUid = selectedUid;
    this.highlightedUids = new Set(highlightedUids);
    this.oppAttackPad.material.opacity = showAttackPad ? 0.75 : 0.0;
  }

  updateState(state) {
    this.state = state;
    this._hoverRaycastDirty = true;
    const meIdx = state.viewerIndex;
    const oppIdx = 1 - meIdx;
    const me = state.players[meIdx];
    const opp = state.players[oppIdx];

    // Update deck stack heights
    this.deckStacks.me.visible = me.deckCount > 0;
    this.deckStacks.me.scale.y = Math.max(0.15, me.deckCount / 30);
    this.deckStacks.opp.visible = opp.deckCount > 0;
    this.deckStacks.opp.scale.y = Math.max(0.15, opp.deckCount / 30);

    let mulliganPlayer = null;

    // Handle lastEvent VFX
    if (state.lastEvent && state.lastEvent.id !== this._lastEventId) {
      this._lastEventId = state.lastEvent.id;
      const ev = state.lastEvent;
      if (ev.type === 'shield_break') {
        const z = ev.defender === meIdx ? 4.9 : -4.9;
        this.spawnVfxRing(0, z, 0xf59e0b);
      } else if (ev.type === 'summon') {
        const z = ev.player === meIdx ? 2.7 : -2.7;
        const def = CARDS[ev.cardId];
        const col = def ? CIVILIZATIONS[def.civ].glow : 0x38bdf8;
        this.spawnVfxRing(0, z, col);
      } else if (ev.type === 'mulligan') {
        mulliganPlayer = ev.player;
        for (const uid of ev.returnedUids) {
          const entry = this.cardMeshes.get(uid);
          if (entry) this._queueCardToDeck(uid, entry);
        }
      }
    }

    const activeUids = new Set();
    let handArrivalIndex = 0;

    const placeCard = (cardData, zone, isMine, pos, euler, scale = 1) => {
      activeUids.add(cardData.uid);
      let entry = this.cardMeshes.get(cardData.uid);
      let startsAtDeck = false;
      let movedFromShieldToHand = false;
      if (!entry) {
        const mesh = this._createCardMesh(cardData);
        if (zone === 'hand') {
          mesh.position.copy(this._getDeckPosition(isMine));
          mesh.scale.setScalar(0.9);
          startsAtDeck = true;
        }
        entry = {
          mesh,
          wasHidden: !!cardData.hidden,
          targetPos: new THREE.Vector3(),
          targetQuat: new THREE.Quaternion(),
          targetScale: new THREE.Vector3(1, 1, 1),
          data: cardData,
          zone,
          isMine,
          waitingForMulligan:
            zone === 'hand' && mulliganPlayer !== null && isMine === (mulliganPlayer === meIdx)
        };
        this.cardMeshes.set(cardData.uid, entry);
      } else {
        movedFromShieldToHand = entry.zone === 'shields' && zone === 'hand';
        this._updateCardTextureIfRevealed(entry, cardData);
        entry.data = cardData;
        entry.zone = zone;
        entry.isMine = isMine;
      }

      entry.targetPos.copy(pos);
      entry.targetQuat.setFromEuler(euler);
      entry.targetScale.setScalar(scale);
      if (startsAtDeck) {
        this._startCardMotion(entry, 0.9, handArrivalIndex * 0.12);
        handArrivalIndex++;
      } else if (movedFromShieldToHand) {
        this._startCardMotion(entry, 0.85, handArrivalIndex * 0.08);
        handArrivalIndex++;
      }
    };

    const layoutRow = (cards, z, y, isMine, zone, opts = {}) => {
      const { spacing = 1.75, faceDown = false, upsideDown = false, fanHand = false } = opts;
      const n = cards.length;
      const actualSpacing = n > 6 ? (spacing * 6) / n : spacing;
      const startX = -((n - 1) * actualSpacing) / 2;

      cards.forEach((c, i) => {
        const x = startX + i * actualSpacing;
        let cy = y + i * 0.004;
        let cz = z;
        let rx = faceDown && isMine ? Math.PI : 0;
        let ry = upsideDown ? Math.PI : 0;
        let rz = faceDown && !isMine ? Math.PI : 0;

        if (c.tapped && !faceDown) {
          ry += -Math.PI / 2;
        }

        if (fanHand && isMine) {
          // 2x larger hand cards positioned along bottom edge showing top 2/3
          rx = 0.78;
          cy = 0.85 + i * 0.02;
          cz = 12.6 + Math.abs(i - (n - 1) / 2) * 0.16;
          rz = -(i - (n - 1) / 2) * 0.04;
        } else if (fanHand && !isMine) {
          rx = -0.35;
          cy = 1.4;
          cz = -9.3;
        }

        placeCard(c, zone, isMine, new THREE.Vector3(x, cy, cz), new THREE.Euler(rx, ry, rz), fanHand && isMine ? 3.5 : 0.9);
      });
    };

    // Player (Me) Zones
    layoutRow(me.battle, 2.7, 0.08, true, 'battle', { spacing: 1.7 });
    layoutRow(me.shields, 4.9, 0.06, true, 'shields', { spacing: 1.55, faceDown: true });
    layoutRow(me.mana, 7.0, 0.05, true, 'mana', { spacing: 1.4, upsideDown: true });
    layoutRow(me.hand, 12.6, 0.85, true, 'hand', { spacing: 3.8, fanHand: true });

    // Opponent Zones
    layoutRow(opp.battle, -2.7, 0.08, false, 'battle', { spacing: 1.7 });
    layoutRow(opp.shields, -4.9, 0.06, false, 'shields', { spacing: 1.55, faceDown: true });
    layoutRow(opp.mana, -7.0, 0.05, false, 'mana', { spacing: 1.4 });
    layoutRow(opp.hand, -9.3, 1.4, false, 'hand', { spacing: 1.15, faceDown: true, fanHand: true });

    // Graveyard piles (stack top cards)
    me.graveyard.forEach((c, i) => {
      placeCard(c, 'graveyard', true, new THREE.Vector3(7.6, 0.04 + i * 0.03, 2.7), new THREE.Euler(0, 0, 0), 0.85);
    });
    opp.graveyard.forEach((c, i) => {
      placeCard(c, 'graveyard', false, new THREE.Vector3(-7.6, 0.04 + i * 0.03, -2.7), new THREE.Euler(0, Math.PI, 0), 0.85);
    });

    // Remove cards no longer in any zone
    for (const [uid, entry] of this.cardMeshes.entries()) {
      if (!activeUids.has(uid)) {
        this.scene.remove(entry.mesh);
        this._disposeCardMesh(entry.mesh);
        this.cardMeshes.delete(uid);
      }
    }
    this._cardRaycastTargets = Array.from(this.cardMeshes.values(), (entry) => entry.mesh);
  }

  setPaused(paused) {
    if (this._paused === paused) return;
    this._paused = paused;
    cancelAnimationFrame(this._raf);
    if (!paused && !document.hidden && !this._isDisposed) {
      this.clock.start();
      this._hoverRaycastDirty = true;
      this._animate();
    }
  }

  _animate() {
    if (this._isDisposed || this._paused || document.hidden) return;
    this._raf = requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    // Smooth card interpolation + hover/highlight lift + drag
    const lerpSpeed = 1 - Math.pow(0.0008, dt);
    const dragLerpSpeed = 1 - Math.pow(0.00001, dt);
    let cardsMoving = false;

    for (const [uid, entry] of this.cardMeshes.entries()) {
      if (entry.waitingForMulligan) {
        if (this.flyingCards.length > 0) continue;
        entry.waitingForMulligan = false;
      }

      const isDragged =
        this.dragState &&
        this.dragState.mode === 'hand' &&
        this.dragState.isDragging &&
        this.dragState.uid === uid;
      if (isDragged) {
        entry.motion = null;
        entry.mesh.material[2].emissive.setHex(this.dragState.dropZone === 'mana' ? 0x22c55e : 0x38bdf8);
        entry.mesh.material[2].emissiveIntensity = 0.4;
        entry.mesh.position.lerp(this.dragWorldPos, dragLerpSpeed);
        entry.mesh.quaternion.slerp(this._dragQuat, dragLerpSpeed);
        entry.mesh.scale.lerp(this._dragScale, dragLerpSpeed);
        continue;
      }

      const isAttackSource =
        this.dragState &&
        this.dragState.mode === 'attack' &&
        this.dragState.isDragging &&
        this.dragState.uid === uid;
      const isAttackHoveredTarget =
        this.dragState &&
        this.dragState.mode === 'attack' &&
        this.dragState.attackTarget?.uid === uid;

      const target = this._tempTarget.copy(entry.targetPos);
      const scaleTarget = this._tempScale.copy(entry.targetScale);

      const isHovered = uid === this.hoveredUid;
      const isSelected = uid === this.selectedUid;
      const isHighlighted = this.highlightedUids.has(uid);

      if (isHovered && entry.zone === 'hand' && entry.isMine) {
        target.y += 0.95;
        target.z -= 0.65;
        scaleTarget.multiplyScalar(1.08);
      } else if (isHovered || isSelected) {
        target.y += 0.32;
      }

      if (isSelected || isAttackSource) {
        entry.mesh.material[2].emissive.setHex(isAttackSource ? 0xef4444 : 0x38bdf8);
        entry.mesh.material[2].emissiveIntensity = 0.4;
      } else if (isHighlighted || isAttackHoveredTarget) {
        entry.mesh.material[2].emissive.setHex(isAttackHoveredTarget ? 0xef4444 : 0xf59e0b);
        entry.mesh.material[2].emissiveIntensity = 0.3 + Math.sin(t * 6) * 0.2;
      } else {
        entry.mesh.material[2].emissive.setHex(0x000000);
        entry.mesh.material[2].emissiveIntensity = 0;
      }

      if (entry.motion) {
        const motion = entry.motion;
        if (motion.delay > 0) {
          motion.delay = Math.max(0, motion.delay - dt);
          cardsMoving = true;
          continue;
        }
        motion.elapsed = Math.min(motion.duration, motion.elapsed + dt);
        const progress = motion.elapsed / motion.duration;
        const eased = progress * progress * (3 - 2 * progress);
        entry.mesh.position.lerpVectors(motion.startPos, target, eased);
        entry.mesh.quaternion.slerpQuaternions(motion.startQuat, entry.targetQuat, eased);
        entry.mesh.scale.lerpVectors(motion.startScale, scaleTarget, eased);
        if (progress === 1) entry.motion = null;
        else cardsMoving = true;
      } else {
        if (
          entry.mesh.position.distanceToSquared(target) > 0.00001 ||
          Math.abs(entry.mesh.quaternion.dot(entry.targetQuat)) < 0.99999 ||
          entry.mesh.scale.distanceToSquared(scaleTarget) > 0.00001
        ) {
          cardsMoving = true;
        }
        entry.mesh.position.lerp(target, lerpSpeed);
        entry.mesh.quaternion.slerp(entry.targetQuat, lerpSpeed);
        entry.mesh.scale.lerp(scaleTarget, lerpSpeed);
      }
    }

    for (let i = this.flyingCards.length - 1; i >= 0; i--) {
      const flight = this.flyingCards[i];
      if (flight.delay > 0) {
        flight.delay = Math.max(0, flight.delay - dt);
        continue;
      }
      flight.elapsed = Math.min(flight.duration, flight.elapsed + dt);
      const progress = flight.elapsed / flight.duration;
      const eased = progress * progress * (3 - 2 * progress);
      flight.mesh.position.lerpVectors(flight.startPos, flight.targetPos, eased);
      flight.mesh.quaternion.slerpQuaternions(flight.startQuat, flight.targetQuat, eased);
      flight.mesh.scale.lerpVectors(flight.startScale, flight.targetScale, eased);
      if (progress === 1) {
        this.scene.remove(flight.mesh);
        this._disposeCardMesh(flight.mesh);
        this.flyingCards.splice(i, 1);
      }
    }

    if (this._hoverRaycastDirty) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this._cardRaycastTargets, false);
      const nextHover = hits.length > 0 ? hits[0].object.userData.uid : null;

      if (nextHover !== this.hoveredUid) {
        this.hoveredUid = nextHover;
        if (this.callbacks.onHoverCard) {
          const entry = nextHover ? this.cardMeshes.get(nextHover) : null;
          this.callbacks.onHoverCard(entry || null);
        }
      }
      this._hoverRaycastDirty = false;
    }
    if (cardsMoving) this._hoverRaycastDirty = true;

    // Animate Attack Pad pulse
    if (this.oppAttackPad.material.opacity > 0.05) {
      const s = 1 + Math.sin(t * 5) * 0.12;
      this.oppAttackPad.scale.set(s, s, 1);
    }

    // Animate VFX rings
    for (let i = this.vfxRings.length - 1; i >= 0; i--) {
      const r = this.vfxRings[i];
      r.age += dt;
      const progress = r.age / 0.65;
      if (progress >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.vfxRings.splice(i, 1);
      } else {
        const s = 1 + progress * 5.5;
        r.mesh.scale.set(s, s, 1);
        r.mesh.material.opacity = 1 - progress;
      }
    }

    // Subtle particle drift
    if (this.particles) {
      this.particles.rotation.y = t * 0.03;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this._isDisposed = true;
    cancelAnimationFrame(this._raf);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
    this.renderer.domElement.removeEventListener('pointermove', this._onPointerMove);
    this.renderer.domElement.removeEventListener('click', this._onClick);
    this.renderer.dispose();
  }
}
