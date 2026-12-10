import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Chess, Square } from "chess.js";

type Props = {
  game: Chess;
  selected: Square | null;
  moves: Square[];
  flipped: boolean;
  onSquare: (square: Square) => void;
};

const CLICK_SLOP_PX = 6;
const YAW_EASING = 0.14;

type PointerStart = { x: number; y: number; pointerId: number };

export default function ChessScene({ game, selected, moves, flipped, onSquare }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const callback = useRef(onSquare);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const targetYawRef = useRef<number | null>(null);
  const currentYawRef = useRef<number | null>(null);
  const lastFlippedRef = useRef(flipped);
  const initialYawRef = useRef<number>(Math.atan2(9, 14));
  const [unavailable, setUnavailable] = useState(false);
  callback.current = onSquare;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      setUnavailable(true);
      return;
    }

    setUnavailable(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.userSelect = "none";
    renderer.domElement.style.display = "block";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a2820);

    const camera = new THREE.PerspectiveCamera(34, 1, .1, 100);
    cameraRef.current = camera;
    const baseYaw = flipped ? Math.atan2(-9, -14) : Math.atan2(9, 14);
    if (lastFlippedRef.current !== flipped) {
      lastFlippedRef.current = flipped;
      currentYawRef.current = baseYaw;
      targetYawRef.current = baseYaw;
    } else if (currentYawRef.current === null || targetYawRef.current === null) {
      currentYawRef.current = baseYaw;
      targetYawRef.current = baseYaw;
    }
    initialYawRef.current = baseYaw;
    const initialYaw = currentYawRef.current ?? baseYaw;
    camera.position.set(Math.sin(initialYaw) * 9, 12.5, Math.cos(initialYaw) * 14);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.HemisphereLight(0xfff7df, 0x344936, 2.2));
    const key = new THREE.DirectionalLight(0xffedc7, 3.3);
    key.position.set(-5, 15, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    key.shadow.bias = -.00025;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xbfd1ff, .7);
    fill.position.set(8, 8, -8);
    scene.add(fill);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const std = (color: number, roughness = .42, metalness = 0) => {
      const value = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      materials.push(value);
      return value;
    };

    const ivory = std(0xf4ecd7, .30, .03);
    const ivoryEdge = std(0xded3b8, .34, .02);
    const ebony = std(0x26352d, .27, .08);
    const ebonyEdge = std(0x162119, .30, .06);
    const maple = std(0xe9dfbd, .58);
    const walnut = std(0x8a6545, .62);
    const walnutEdge = std(0x674833, .55);
    const gold = std(0xb6a977, .38, .45);
    const frame = std(0x303e33, .40, .18);
    const selectedTile = std(0xd4df8a, .48);
    const moveTile = std(0xa6b978, .52);

    const addMesh = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      parent: THREE.Object3D,
      x = 0,
      y = 0,
      z = 0,
    ) => {
      geometries.push(geometry);
      const object = new THREE.Mesh(geometry, material);
      object.position.set(x, y, z);
      object.castShadow = true;
      object.receiveShadow = true;
      parent.add(object);
      return object;
    };

    addMesh(new THREE.BoxGeometry(8.82,.18,8.82), frame, scene, 0,-.35,0);
    addMesh(new THREE.BoxGeometry(8.58,.16,8.58), walnutEdge, scene, 0,-.23,0);

    for (let rank = 1; rank <= 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const square = `${"abcdefgh"[file]}${rank}` as Square;
        const isLight = (file + rank - 1) % 2 === 1;
        const tileMaterial = square === selected
          ? selectedTile
          : moves.includes(square)
            ? moveTile
            : isLight
              ? maple
              : walnut;

        const tile = addMesh(
          new THREE.BoxGeometry(.992,.105,.992),
          tileMaterial,
          scene,
          file - 3.5,
          -.105,
          4.5 - rank,
        );
        tile.userData.square = square;
      }
    }

    const profiles: Record<string, [number, number][]> = {
      p: [[0,0],[.29,0],[.34,.055],[.31,.12],[.23,.17],[.16,.38],[.20,.44],[.14,.49]],
      r: [[0,0],[.34,0],[.37,.055],[.31,.13],[.24,.18],[.22,.55],[.29,.61],[.29,.69],[.22,.74]],
      n: [[0,0],[.34,0],[.37,.055],[.31,.13],[.24,.18],[.23,.31],[.21,.49],[.17,.62]],
      b: [[0,0],[.34,0],[.37,.055],[.31,.13],[.24,.18],[.15,.55],[.23,.61],[.16,.67],[.12,.82],[.07,.88]],
      q: [[0,0],[.35,0],[.38,.055],[.32,.13],[.25,.18],[.15,.63],[.27,.69],[.31,.78],[.25,.84]],
      k: [[0,0],[.36,0],[.39,.055],[.33,.13],[.26,.18],[.16,.66],[.29,.74],[.25,.83],[.16,.87]],
    };

    const makePiece = (square: Square, piece: { color: "w" | "b"; type: "p" | "n" | "b" | "r" | "q" | "k" }) => {
      const file = "abcdefgh".indexOf(square[0]!);
      const rank = Number(square[1]);
      const group = new THREE.Group();
      group.position.set(file - 3.5, -.045, 4.5 - rank);
      scene.add(group);

      const main = piece.color === "w" ? ivory : ebony;
      const edge = piece.color === "w" ? ivoryEdge : ebonyEdge;

      addMesh(new THREE.CylinderGeometry(.31,.36,.10,40), edge, group, 0,.06,0);
      addMesh(new THREE.CylinderGeometry(.28,.31,.08,40), main, group, 0,.14,0);
      const points = profiles[piece.type].map(([x,y]) => new THREE.Vector2(x,y));
      addMesh(new THREE.LatheGeometry(points, 48), main, group, 0,.18,0);

      if (piece.type === "p") {
        addMesh(new THREE.SphereGeometry(.18,28,18), main, group, 0,.72,0);
      }

      if (piece.type === "r") {
        addMesh(new THREE.CylinderGeometry(.30,.30,.10,32), main, group, 0,.82,0);
        for (let i = 0; i < 4; i++) {
          const angle = i * Math.PI / 2;
          addMesh(new THREE.BoxGeometry(.16,.18,.16), main, group, Math.cos(angle)*.23,.95,Math.sin(angle)*.23);
        }
        addMesh(new THREE.CylinderGeometry(.34,.32,.08,32), edge, group, 0,.84,0);
      }

      if (piece.type === "n") {
        const shape = new THREE.Shape();
        shape.moveTo(-.18,.28); shape.lineTo(-.21,.58); shape.lineTo(-.12,.84);
        shape.lineTo(.04,.94); shape.lineTo(.17,.80); shape.lineTo(.31,.65);
        shape.lineTo(.22,.53); shape.lineTo(.10,.56); shape.lineTo(-.05,.44);
        shape.lineTo(-.12,.30); shape.closePath();
        const horse = addMesh(new THREE.ExtrudeGeometry(shape,{depth:.20,bevelEnabled:true,bevelThickness:.035,bevelSize:.025,bevelSegments:3}), main, group, 0,.18,-.10);
        horse.rotation.y = piece.color === "w" ? 0 : Math.PI;
        addMesh(new THREE.SphereGeometry(.07,16,10), edge, group, -.05,.98,.03);
      }

      if (piece.type === "b") {
        addMesh(new THREE.SphereGeometry(.14,24,16), main, group, 0,.98,0);
        const slit = addMesh(new THREE.CapsuleGeometry(.035,.20,4,10), edge, group, .11,.82,0);
        slit.rotation.z = -.55;
        addMesh(new THREE.TorusGeometry(.17,.035,12,24), main, group, 0,.70,0).rotation.x = Math.PI/2;
      }

      if (piece.type === "q") {
        addMesh(new THREE.CylinderGeometry(.29,.24,.12,36), main, group, 0,.78,0);
        for (let i=0;i<8;i++) {
          const angle=i*Math.PI/4;
          addMesh(new THREE.SphereGeometry(.067,14,10), main, group, Math.cos(angle)*.25,.99,Math.sin(angle)*.25);
        }
        addMesh(new THREE.SphereGeometry(.10,18,12), gold, group, 0,1.04,0);
        addMesh(new THREE.TorusGeometry(.24,.025,10,32), gold, group, 0,.88,0).rotation.x = Math.PI/2;
      }

      if (piece.type === "k") {
        addMesh(new THREE.TorusGeometry(.24,.032,12,32), edge, group, 0,.82,0).rotation.x = Math.PI/2;
        addMesh(new THREE.BoxGeometry(.075,.34,.075), main, group, 0,1.05,0);
        addMesh(new THREE.BoxGeometry(.25,.075,.075), main, group, 0,1.11,0);
        addMesh(new THREE.SphereGeometry(.09,16,10), gold, group, 0,.92,0);
      }
    };

    for (const rank of [1,2,3,4,5,6,7,8] as const) {
      for (const file of "abcdefgh" as const) {
        const square = `${file}${rank}` as Square;
        const piece = game.get(square);
        if (piece) makePiece(square, piece);
      }
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controlsRef.current = controls;
    controls.target.set(0, 0.15, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.enableRotate = false;
    controls.mouseButtons = {
      LEFT: undefined,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: undefined,
    };
    controls.minDistance = 10;
    controls.maxDistance = 24;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.saveState();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerStart: PointerStart | null = null;

    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      pointerStart = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
      try {
        renderer.domElement.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture may be unavailable in test environments or older browsers.
      }
    };

    const cancelPointer = (event: PointerEvent) => {
      if (pointerStart?.pointerId === event.pointerId) pointerStart = null;
    };

    const click = (event: PointerEvent) => {
      const start = pointerStart;
      if (event.button !== 0 || !start || start.pointerId !== event.pointerId) return;
      pointerStart = null;
      const distance = Math.hypot(event.clientX - start.x, event.clientY - start.y);
      if (distance > CLICK_SLOP_PX) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.set(
        (event.clientX - rect.left) / rect.width * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(scene.children, true).find((item) => item.object.userData.square);
      if (hit?.object.userData.square) callback.current(hit.object.userData.square as Square);
    };

    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointerup", click);
    renderer.domElement.addEventListener("pointercancel", cancelPointer);
    renderer.domElement.addEventListener("lostpointercapture", cancelPointer);

    const resize = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    let frameId = 0;
    const animate = () => {
      const targetYaw = targetYawRef.current;
      const currentYaw = currentYawRef.current;
      if (targetYaw !== null && currentYaw !== null) {
        const deltaYaw = targetYaw - currentYaw;
        if (Math.abs(deltaYaw) > 0.0005) {
          const nextYaw = currentYaw + deltaYaw * YAW_EASING;
          currentYawRef.current = nextYaw;
          const offset = camera.position.clone().sub(controls.target);
          const radius = Math.hypot(offset.x, offset.z);
          camera.position.x = controls.target.x + Math.sin(nextYaw) * radius;
          camera.position.z = controls.target.z + Math.cos(nextYaw) * radius;
        } else {
          currentYawRef.current = targetYaw;
        }
      }
      controls.update();
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", down);
      renderer.domElement.removeEventListener("pointerup", click);
      renderer.domElement.removeEventListener("pointercancel", cancelPointer);
      renderer.domElement.removeEventListener("lostpointercapture", cancelPointer);
      controls.dispose();
      controlsRef.current = null;
      cameraRef.current = null;
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [game, game.fen(), selected, moves.join(" "), flipped]);

  function rotate(delta: number) {
    const targetYaw = targetYawRef.current;
    if (targetYaw === null) return;
    targetYawRef.current = targetYaw + delta;
  }

  function zoom(delta: number) {
    const controls = controlsRef.current;
    const camera = cameraRef.current;
    if (!controls || !camera) return;
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() + delta, 10, 24));
    camera.position.copy(controls.target).add(offset);
    camera.lookAt(controls.target);
    controls.update();
  }

  function resetView() {
    const controls = controlsRef.current;
    const camera = cameraRef.current;
    if (!controls || !camera) return;
    const target = controls.target;
    const currentYaw = currentYawRef.current ?? initialYawRef.current;
    const offset = camera.position.clone().sub(target);
    const radius = Math.hypot(offset.x, offset.z);
    const resetRadius = Math.sqrt(9 * 9 + 14 * 14);
    const distance = THREE.MathUtils.clamp(resetRadius, controls.minDistance, controls.maxDistance);
    const vertical = Math.sqrt(Math.max(0, distance * distance - resetRadius * resetRadius)) + 12.5 - 12.5;
    camera.position.set(
      target.x + Math.sin(currentYaw) * radius,
      12.5,
      target.z + Math.cos(currentYaw) * radius,
    );
    // Restore the original camera distance while allowing the azimuth to ease back.
    const originalDirection = camera.position.clone().sub(target).normalize();
    camera.position.copy(target).addScaledVector(originalDirection, distance);
    camera.position.y = target.y + vertical;
    targetYawRef.current = initialYawRef.current;
    controls.update();
  }

  const fallbackSymbols: Record<string, string> = {
    wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
    bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟",
  };
  const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = flipped ? "hgfedcba" : "abcdefgh";

  return (
    <div className="chess-scene-shell">
      <div className="chess-scene" ref={hostRef} aria-label="Interactive 3D tournament chess board">
        {unavailable && (
          <div className="chess-perspective">
            <div className="chess-perspective-board">
              {ranks.flatMap((rank) => [...files].map((file) => {
                const square = `${file}${rank}` as Square;
                const piece = game.get(square);
                const dark = ("abcdefgh".indexOf(file) + (rank - 1)) % 2 === 1;
                return (
                  <button
                    key={square}
                    type="button"
                    aria-label={`${square}${piece ? ` ${piece.color === "w" ? "white" : "black"} ${piece.type}` : " empty"}`}
                    className={dark ? "dark" : "light"}
                    onClick={() => callback.current(square)}
                  >
                    <span>{piece ? fallbackSymbols[piece.color + piece.type] : ""}</span>
                  </button>
                );
              }))}
            </div>
          </div>
        )}
      </div>
      <div className="chess-scene-controls" aria-label="3D board controls">
        <button type="button" aria-label="Rotate board left" onClick={() => rotate(-Math.PI / 8)}>←</button>
        <button type="button" aria-label="Rotate board right" onClick={() => rotate(Math.PI / 8)}>→</button>
        <button type="button" aria-label="Zoom in" onClick={() => zoom(-1)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(1)}>−</button>
        <button type="button" aria-label="Reset 3D board view" onClick={resetView}>Reset view</button>
      </div>
    </div>
  );
}
