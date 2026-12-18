
import * as THREE from "three";
// ===== AUDIO SYSTEM =====

let audioCtx;
let masterVolume;
let delayNode;      // 旋律專用回音軌
let noiseBuffer;    // 共用白噪音（車流、小鼓、鈸一起用，省效能）
let musicTimer;
let musicStep = 0;
let audioStarted = false;

const STEP_MS = 230; // 每一拍（八分音符）的毫秒數，數字越小節奏越快

function createNoiseBuffer() {
  const buffer = audioCtx.createBuffer(
    1,
    audioCtx.sampleRate * 2,
    audioCtx.sampleRate
  );
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function initAudio() {
  if (audioStarted) {
    audioCtx.resume();
    return;
  }

  audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  masterVolume = audioCtx.createGain();
  masterVolume.gain.value = 0.35;

  // 防破音壓縮器：樂器疊多層後聲音更紮實、不會爆音
  const compressor = audioCtx.createDynamicsCompressor();
  masterVolume.connect(compressor);
  compressor.connect(audioCtx.destination);

  // 簡易回音（只給旋律與琶音用，營造空間感）
  delayNode = audioCtx.createDelay();
  delayNode.delayTime.value = (STEP_MS / 1000) * 1.5; // 附點八分音符回音
  const delayFeedback = audioCtx.createGain();
  delayFeedback.gain.value = 0.28;
  const delayFilter = audioCtx.createBiquadFilter();
  delayFilter.type = "lowpass";
  delayFilter.frequency.value = 1800; // 讓回音越來越柔和

  delayNode.connect(delayFilter);
  delayFilter.connect(delayFeedback);
  delayFeedback.connect(delayNode);
  delayFilter.connect(masterVolume);

  noiseBuffer = createNoiseBuffer();

  audioStarted = true;
  audioCtx.resume();

  startTrafficSound();
}

// 基本單音（保留相容原本的腳步與撞車音效，加上圓潤淡入與可選回音）
function playTone(freq, duration, type = "sine", volume = 0.1, sendEcho = false) {
  if (!audioCtx) return;

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = type;
  osc.frequency.value = freq;

  const attack = Math.min(0.01, duration * 0.2);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(masterVolume);

  if (sendEcho && delayNode) {
    gain.connect(delayNode);
  }

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

// 新增：柔和和弦鋪底（Pad）
function playPad(freqs, duration, volume = 0.025) {
  if (!audioCtx) return;

  const now = audioCtx.currentTime;
  const filter = audioCtx.createBiquadFilter();
  const gain = audioCtx.createGain();

  filter.type = "lowpass";
  filter.frequency.value = 850; // 切掉高頻刺耳聲，讓它退在背景

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.18);
  gain.gain.setValueAtTime(volume * 0.85, now + duration * 0.55);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  filter.connect(gain);
  gain.connect(masterVolume);

  freqs.forEach((f) => {
    const osc = audioCtx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = f;
    osc.connect(filter);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  });
}

// 新增：有「咚」的彈性大鼓（頻率快速往下滑）
function playKick(volume = 0.11) {
  if (!audioCtx) return;

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(145, now);
  osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);

  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

  osc.connect(gain);
  gain.connect(masterVolume);

  osc.start(now);
  osc.stop(now + 0.2);
}

// 新增：小鼓（噪音經過中頻帶通濾波）
function playSnare(volume = 0.04) {
  if (!audioCtx || !noiseBuffer) return;

  const now = audioCtx.currentTime;
  const noise = audioCtx.createBufferSource();
  const filter = audioCtx.createBiquadFilter();
  const gain = audioCtx.createGain();

  noise.buffer = noiseBuffer;
  filter.type = "bandpass";
  filter.frequency.value = 1800;
  filter.Q.value = 1.2;

  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(masterVolume);

  noise.start(now, Math.random() * 1.5, 0.1);
}

// 新增：閉鈸／開鈸（短促高頻噪音）
function playHiHat(volume = 0.02, duration = 0.035) {
  if (!audioCtx || !noiseBuffer) return;

  const now = audioCtx.currentTime;
  const noise = audioCtx.createBufferSource();
  const filter = audioCtx.createBiquadFilter();
  const gain = audioCtx.createGain();

  noise.buffer = noiseBuffer;
  filter.type = "highpass";
  filter.frequency.value = 6500;

  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(masterVolume);

  noise.start(now, Math.random() * 1.5, duration + 0.01);
}

// 背景多層電子節奏（4 小節、32 步循環）
function startMusic() {
  if (!audioCtx || musicTimer) return;

  const stepSec = STEP_MS / 1000;

  // 四小節和弦進行：F -> G -> Am -> C（搭你原本旋律的味道）
  const chords = [
    [174.61, 220.00, 261.63], // F
    [196.00, 246.94, 293.66], // G
    [220.00, 261.63, 329.63], // Am
    [261.63, 329.63, 392.00], // C
  ];

  // 低音貝斯根音（F2, G2, A2, C3）
  const bass = [87.31, 98.00, 110.00, 130.81];

  // 32 步主旋律（0 = 休止符，讓樂句有呼吸感）
  const melody = [
    // 第 1 小節 (F)：保留你原本的開頭
    392, 440, 523.25, 0,    440, 349.23, 392, 0,
    // 第 2 小節 (G)：往上揚一點
    392, 493.88, 587.33, 493.88, 440, 0, 392, 0,
    // 第 3 小節 (Am)：轉折收一點情緒
    523.25, 440, 392, 329.63, 440, 0, 523.25, 0,
    // 第 4 小節 (C)：明亮收尾再接回開頭
    659.25, 587.33, 523.25, 392, 440, 0, 392, 0,
  ];

  musicTimer = setInterval(() => {
    if (!gameRunning) return;

    const stepInLoop = musicStep % 32;
    const bar = Math.floor(stepInLoop / 8); // 第幾小節 (0~3)
    const beat = stepInLoop % 8;            // 小節內第幾拍 (0~7)

    // 1. 和弦鋪底（每小節第一拍彈一次長音）
    if (beat === 0) {
      playPad(chords[bar], stepSec * 8, 0.025);
    }

    // 2. 低音貝斯（第 1、5 步厚實根音，第 7 步高八度跳音做出律動）
    if (beat === 0 || beat === 4) {
      playTone(bass[bar], stepSec * 1.4, "triangle", 0.055);
    } else if (beat === 6) {
      playTone(bass[bar] * 2, stepSec * 0.7, "sine", 0.03);
    }

    // 3. 主旋律（開啟輕微回音）
    const note = melody[stepInLoop];
    if (note > 0) {
      playTone(note, stepSec * 0.85, "triangle", 0.035, true);
    }

    // 4. 打擊樂節奏組
    if (beat === 0 || beat === 4) {
      playKick(0.11);
    }
    if (beat === 2 || beat === 6) {
      playSnare(0.04);
    }
    // 鈸：反拍稍重、最後一拍稍微打開，節奏感會活很多
    playHiHat(beat % 2 === 1 ? 0.022 : 0.01, beat === 7 ? 0.08 : 0.035);

    // 5. 閃亮分解和弦琶音（只在第 3、4 小節進場，製造段落層次）
    if (bar >= 2 && beat % 2 === 1) {
      const chord = chords[bar];
      const arpNote = chord[Math.floor(beat / 2) % chord.length] * 2;
      playTone(arpNote, stepSec * 0.6, "sine", 0.018, true);
    }

    musicStep++;
  }, STEP_MS);
}

function stopMusic(reset = false) {
  clearInterval(musicTimer);
  musicTimer = null;
  if (reset) musicStep = 0; // 重開遊戲時可以傳 stopMusic(true) 從頭播
}

// 車流環境聲（直接共用 noiseBuffer）
function startTrafficSound() {
  if (!noiseBuffer) return;

  const noise = audioCtx.createBufferSource();
  const filter = audioCtx.createBiquadFilter();
  const volume = audioCtx.createGain();

  noise.buffer = noiseBuffer;
  noise.loop = true;

  filter.type = "lowpass";
  filter.frequency.value = 250;

  volume.gain.value = 0.018;

  noise.connect(filter);
  filter.connect(volume);
  volume.connect(masterVolume);

  noise.start();
}

// 刺蝟腳步
function playFootstep() {
  playTone(95, 0.055, "sine", 0.025);
}

// 撞車音效
function playCrash() {
  playTone(180, 0.3, "sawtooth", 0.12);
  setTimeout(() => playTone(90, 0.4, "triangle", 0.1), 100);
}

// ==========================
// 1. 建立 3D 場景
// ==========================

const scene = new THREE.Scene();

scene.background = new THREE.Color("#c8c1b2");

// 霧氣，讓遠方有復古遊戲的感覺
scene.fog = new THREE.Fog("#c8c1b2", 18, 55);

// 攝影機
const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  100
);

camera.position.set(0, 8, 11);
camera.lookAt(0, 0, -3);

// ==========================
// 2. 建立渲染器
// ==========================

const renderer = new THREE.WebGLRenderer({
  antialias: false
});

renderer.setPixelRatio(0.65);

renderer.setSize(
  window.innerWidth,
  window.innerHeight
);

renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;

renderer.outputColorSpace = THREE.SRGBColorSpace;

document.getElementById("game").appendChild(
  renderer.domElement
);

// ==========================
// 3. 燈光
// ==========================

const ambientLight = new THREE.AmbientLight(
  0xffffff,
  1.8
);

scene.add(ambientLight);

const sun = new THREE.DirectionalLight(
  0xffe2bd,
  2.5
);

sun.position.set(-5, 12, 8);
sun.castShadow = true;

scene.add(sun);

// ==========================
// 4. 材質工具
// ==========================

function material(color) {
  return new THREE.MeshLambertMaterial({
    color: color,
    flatShading: true
  });
}

// ==========================
// 5. 建立公路
// ==========================

// 草地
const grass = new THREE.Mesh(
  new THREE.PlaneGeometry(100, 100),
  material("#79916a")
);

grass.rotation.x = -Math.PI / 2;
grass.position.y = -0.08;
grass.position.z = -20;

scene.add(grass);

 // ==========================
 // 森林系統
 // ==========================

const trees = [];

// 建立低多邊形樹木
function createTree(x, z, scale) {

  const tree = new THREE.Group();

  // 樹幹
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.12, 0.2, 1.5, 5
    ),
    material("#59402a")
  );

  trunk.position.y = 0.75;
  tree.add(trunk);

  // 樹葉顏色
  const greens = [
    "#304e35",
    "#3e6741",
    "#58794a",
    "#718b50",
    "#294638"
  ];

  // 三層松樹
  for (let i = 0; i < 3; i++) {

    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(
        1.1 - i * 0.18,
        2.1,
        5
      ),
      material(greens[
        Math.floor(Math.random() * greens.length)
      ])
    );

    leaves.position.y = 1.8 + i * 0.85;
    leaves.rotation.y = Math.random() * 1;

    tree.add(leaves);
  }

  // 隨機傾斜
  tree.rotation.z = (Math.random() - 0.5) * 0.12;

  tree.scale.setScalar(scale);
  tree.position.set(x, 0, z);

  scene.add(tree);
  trees.push(tree);
}

// 生成道路兩側森林
for (let i = 0; i < 32; i++) {

  const z = 10 - i * 2.5;

  // 左側森林
  createTree(
    -6 - Math.random() * 4,
    z,
    0.8 + Math.random() * 1.2
  );

  // 右側森林
  createTree(
    6 + Math.random() * 4,
    z - 1,
    0.8 + Math.random() * 1.2
  );
}

// 灌木
function createBush3D(x, z) {

  const bush = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.65, 0),
    material("#496c42")
  );

  bush.position.set(x, 0.45, z);
  bush.scale.set(1.3, 0.8, 1);

  scene.add(bush);
}

// 加入森林灌木
for (let i = 0; i < 20; i++) {

  const z = 8 - i * 3;

  createBush3D(-5.2, z);
  createBush3D(5.2, z - 1.5);
}


// 公路
const road = new THREE.Mesh(
  new THREE.BoxGeometry(8, 0.15, 70),
  material("#55545a")
);

road.position.set(0, 0, -20);
road.receiveShadow = true;

scene.add(road);

// 道路邊線
function createLine(x) {
  const line = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.025, 70),
    material("#e9d9ad")
  );

  line.position.set(x, 0.09, -20);
  scene.add(line);
}

createLine(-3.8);
createLine(3.8);

// 車道虛線
const laneLines = [];

for (let x of [-1.33, 1.33]) {
  for (let i = 0; i < 12; i++) {
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.025, 2),
      material("#e6e0ce")
    );

    line.position.set(x, 0.09, -i * 5);

    scene.add(line);
    laneLines.push(line);
  }
}



// ==========================
// 6. 建立刺蝟
// ==========================

const hedgehog = new THREE.Group();

scene.add(hedgehog);

// 身體
const body = new THREE.Mesh(
  new THREE.SphereGeometry(0.9, 8, 6),
  material("#786044")
);

body.scale.set(1, 0.7, 1.15);
body.position.y = 0.75;
body.castShadow = true;

hedgehog.add(body);

// 臉部
const face = new THREE.Mesh(
  new THREE.SphereGeometry(0.62, 7, 5),
  material("#d7b18c")
);

face.scale.set(1, 0.72, 0.9);
face.position.set(0, 0.75, 0.85);

hedgehog.add(face);

// 鼻子
const nose = new THREE.Mesh(
  new THREE.ConeGeometry(0.22, 0.48, 5),
  material("#c7a080")
);

nose.rotation.x = -Math.PI / 2;
nose.position.set(0, 0.62, 1.35);

hedgehog.add(nose);

// 鼻尖
const noseTip = new THREE.Mesh(
  new THREE.SphereGeometry(0.09, 5, 4),
  material("#302019")
);

noseTip.position.set(0, 0.63, 1.58);
hedgehog.add(noseTip);

// 眼睛
function createEye(x) {
  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 6, 5),
    material("#17110e")
  );

  eye.position.set(x, 0.91, 1.2);
  hedgehog.add(eye);
}

createEye(-0.36);
createEye(0.36);

// ==========================
// 7. 建立背刺
// ==========================

const spikeMaterial = [
  material("#49301d"),
  material("#684326"),
  material("#79502c"),
  material("#56361f")
];

for (let i = 0; i < 85; i++) {

  const angle = Math.random() * Math.PI * 2;

  // 讓背刺主要分布在身體後半部
  const z = -0.15 - Math.random() * 0.95;

  const x = Math.cos(angle) * 0.78;
  const y = 0.78 + Math.sin(angle) * 0.42;

  const spike = new THREE.Mesh(
    new THREE.ConeGeometry(
      0.12 + Math.random() * 0.08,
      0.55 + Math.random() * 0.35,
      4
    ),
    spikeMaterial[i % spikeMaterial.length]
  );

  spike.position.set(x, y, z);

  const direction = new THREE.Vector3(
    x * 0.8,
    0.65 + Math.random() * 0.3,
    -0.3
  ).normalize();

  spike.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    direction
  );

  spike.castShadow = true;
  hedgehog.add(spike);
}

// ==========================
// 8. 建立蘋果
// ==========================

const apple = new THREE.Group();

// 蘋果本體
const appleBody = new THREE.Mesh(
  new THREE.SphereGeometry(0.32, 7, 6),
  material("#b52e1d")
);

appleBody.scale.set(1, 1.1, 0.9);
appleBody.position.y = 0.35;

apple.add(appleBody);

// 蘋果梗
const stem = new THREE.Mesh(
  new THREE.CylinderGeometry(0.035, 0.045, 0.38, 4),
  material("#49351b")
);

stem.position.y = 0.7;
stem.rotation.z = -0.18;

apple.add(stem);

// 蘋果放在刺蝟背上
apple.position.set(0, 1.55, -0.35);

hedgehog.add(apple);

// ==========================
// 9. 建立四隻腳
// ==========================

const legs = [];

for (let x of [-0.48, 0.48]) {
  for (let z of [-0.48, 0.55]) {

    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.42, 0.25),
      material("#9a6640")
    );

    leg.position.set(x, 0.22, z);

    hedgehog.add(leg);
    legs.push(leg);
  }
}

// 刺蝟的位置與方向
hedgehog.position.set(0, 0, 3);

// 旋轉180度，讓背部朝向鏡頭
hedgehog.rotation.y = Math.PI;


// ==========================
// 10. 遊戲系統
// ==========================

const scoreUI = document.getElementById("score");
const bestUI = document.getElementById("best");
const menu = document.getElementById("menu");
const menuTitle = document.getElementById("menuTitle");
const menuText = document.getElementById("menuText");
const startBtn = document.getElementById("startBtn");

let currentLane = 1;
const lanePositions = [-2.5, 0, 2.5];

let cars = [];
let score = 0;
let best = Number(localStorage.getItem("hedgehogBest")) || 0;

let gameRunning = false;
let gameOver = false;

let gameSpeed = 9;
let spawnTimer = 0;

let previousTime = 0;

bestUI.textContent = best;

// ==========================
// 11. 建立 3D 汽車
// ==========================

function createCar() {

  const car = new THREE.Group();

  const colors = [
    "#b94c37",
    "#e0b44f",
    "#527d9c",
    "#8b6d9d",
    "#ded7c8"
  ];

  const color = colors[
    Math.floor(Math.random() * colors.length)
  ];

  // 車身
  const carBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.35, 0.65, 2),
    material(color)
  );

  carBody.position.y = 0.65;
  car.add(carBody);

  // 車頂
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(1.05, 0.55, 1),
    material("#8da5a9")
  );

  roof.position.set(0, 1.15, -0.1);
  car.add(roof);

  // 車輪
  for (let x of [-0.72, 0.72]) {
    for (let z of [-0.65, 0.65]) {

      const wheel = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.38, 0.42),
        material("#242323")
      );

      wheel.position.set(x, 0.38, z);
      car.add(wheel);
    }
  }

  // 車燈
  for (let x of [-0.43, 0.43]) {

    const light = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.12, 0.06),
      material("#fff0b0")
    );

    light.position.set(x, 0.7, 1.03);
    car.add(light);
  }

  const lane = Math.floor(Math.random() * 3);

  car.position.set(
    lanePositions[lane],
    0,
    -35
  );

  car.userData.lane = lane;

  scene.add(car);
  cars.push(car);
}

// ==========================
// 12. 切換車道
// ==========================

function moveLeft() {

  if (!gameRunning) return;

  currentLane = Math.max(0, currentLane - 1);
}

function moveRight() {

  if (!gameRunning) return;

  currentLane = Math.min(2, currentLane + 1);
}

// 鍵盤
document.addEventListener("keydown", (event) => {

  if (
    ["ArrowLeft", "ArrowRight"].includes(event.key)
  ) {
    event.preventDefault();
  }

  if (event.repeat) return;

  if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") {
    moveLeft();
  }

  if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") {
    moveRight();
  }
});

// 手機按鈕
document.getElementById("leftBtn")
  .addEventListener("pointerdown", moveLeft);

document.getElementById("rightBtn")
  .addEventListener("pointerdown", moveRight);

// ==========================
// 13. 開始遊戲
// ==========================

function startGame() {
    initAudio();
startMusic();

  cars.forEach(car => scene.remove(car));
  cars = [];

  score = 0;
  gameSpeed = 9;
  spawnTimer = 0;

  currentLane = 1;

  hedgehog.position.x = 0;

  scoreUI.textContent = 0;

  gameOver = false;
  gameRunning = true;

  menu.classList.add("hidden");
}

startBtn.addEventListener("click", startGame);

// ==========================
// 14. 結束遊戲
// ==========================

function endGame() {
    stopMusic();
playCrash();

  gameRunning = false;
  gameOver = true;

  const finalScore = Math.floor(score);

  if (finalScore > best) {

    best = finalScore;

    localStorage.setItem(
      "hedgehogBest",
      best
    );

    bestUI.textContent = best;
  }

  menuTitle.textContent = "GAME OVER";
  menuText.textContent =
    "DISTANCE: " + finalScore + " m";

  startBtn.textContent = "PLAY AGAIN";

  menu.classList.remove("hidden");
}

// ==========================
// 15. 遊戲更新
// ==========================

function updateGame(dt) {

  // 分數
  score += dt * 10;

  scoreUI.textContent = Math.floor(score);

  // 速度逐漸增加
  gameSpeed = Math.min(
    20,
    9 + score * 0.015
  );

  // 刺蝟移動到指定車道
  const targetX = lanePositions[currentLane];

  hedgehog.position.x +=
    (targetX - hedgehog.position.x) *
    Math.min(1, dt * 12);

  // 刺蝟跑步晃動
  hedgehog.position.y =
    Math.abs(Math.sin(Date.now() * 0.012)) * 0.12;

  hedgehog.rotation.z =
    Math.sin(Date.now() * 0.012) * 0.05;

  // 道路虛線移動
  laneLines.forEach(line => {

    // 森林向後移動
trees.forEach(tree => {

  tree.position.z += gameSpeed * dt * 0.05;

  // 樹木離開畫面後重新出現
  if (tree.position.z > 12) {
    tree.position.z = -65;
  }
});

    line.position.z += gameSpeed * dt;

    if (line.position.z > 8) {
      line.position.z -= 60;
    }
  });

  // 生成汽車
  spawnTimer += dt;

  if (spawnTimer > 1.35) {

    createCar();
    spawnTimer = 0;
  }

  // 汽車移動與碰撞
  for (let i = cars.length - 1; i >= 0; i--) {

    const car = cars[i];

    car.position.z += gameSpeed * dt;

    // 碰撞判定
    const sameLane =
      car.userData.lane === currentLane;

    const nearPlayer =
      Math.abs(car.position.z - hedgehog.position.z) < 1.5;

    if (sameLane && nearPlayer) {

      endGame();
      return;
    }

    // 移除離開畫面的汽車
    if (car.position.z > 10) {

      scene.remove(car);
      cars.splice(i, 1);
    }
  }
}

// ==========================
// 16. 主動畫迴圈
// ==========================

function animate(time) {

  requestAnimationFrame(animate);

  const dt = previousTime
    ? Math.min((time - previousTime) / 1000, 0.05)
    : 0;

  previousTime = time;

  if (gameRunning) {
    updateGame(dt);
  } else if (!gameOver) {

    hedgehog.position.y =
      Math.sin(time * 0.003) * 0.035;
  }

  apple.rotation.z =
    Math.sin(time * 0.003) * 0.04;

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);

// ==========================
// 17. 螢幕尺寸
// ==========================

window.addEventListener("resize", () => {

  camera.aspect =
    window.innerWidth / window.innerHeight;

  camera.updateProjectionMatrix();

  renderer.setSize(
    window.innerWidth,
    window.innerHeight
  );
});
