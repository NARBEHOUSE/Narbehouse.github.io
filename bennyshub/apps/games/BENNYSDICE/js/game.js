const hubGraphics = NarbeGraphics.openGame('dice');
import * as THREE from 'three';
import * as CANNON from 'cannon-es';

// --- App State ---
window.appState = {
    state: 'MENU', // MENU, SETUP, GAME, RULES, PAUSE, SETTINGS
    previousState: 'MENU', // For returning from settings
    gameMode: 'Free Throw',
    players: 1,
    scanIndex: 0,
    diceConfig: { d4: 0, d6: 0, d8: 0, d10: 0, d12: 0, d20: 0 },
    addDie: null, // Will be assigned
    initiativePhase: false, // True during initiative roll - locks controls
    isRolling: false // True during dice roll animation
};

// --- Input State for Backward Scan ---
// NOTE: All input debouncing is handled by scan-manager.js - do NOT add local debounce
const inputState = {
    spacePressed: false,
    enterPressed: false,
    spaceHoldStartTime: 0,
    spaceHoldTimeout: null,
    backwardsScanInterval: null,
    spaceLongTriggered: false,
    config: { longPress: 3000 } // 3s for backward scan
};
// Expose for debugging
window.inputState = inputState;

// Game settings (persisted) - only for local settings, shared settings use managers
const gameSettings = {
    sound: true  // Only local setting - TTS/voice/scan use shared managers
};

// Load/save settings
function loadGameSettings() {
    try {
        const saved = localStorage.getItem('bennysdice_settings');
        if (saved) Object.assign(gameSettings, JSON.parse(saved));
    } catch(e) { console.warn('Failed to load settings', e); }
}
function saveSettings() {
    localStorage.setItem('bennysdice_settings', JSON.stringify(gameSettings));
}
function saveGameSettings() {
    saveSettings();
}

function updateSettingsDisplay() {
    const graphicsItem = document.getElementById('graphics-quality');
    if (graphicsItem) graphicsItem.textContent = hubGraphics.label();
    // Update TTS display (from VoiceManager)
    const ttsValue = document.getElementById('setting-tts-value');
    if (ttsValue) {
        const ttsEnabled = window.NarbeVoiceManager ? window.NarbeVoiceManager.getSettings().ttsEnabled : true;
        ttsValue.textContent = ttsEnabled ? 'On' : 'Off';
    }

    // Update Sound display (local setting)
    const soundValue = document.getElementById('setting-sound-value');
    if (soundValue) soundValue.textContent = gameSettings.sound ? 'On' : 'Off';

    // Update Auto Scan display (from ScanManager)
    const autoScanValue = document.getElementById('setting-autoscan-value');
    if (autoScanValue) {
        const autoScan = window.NarbeScanManager ? window.NarbeScanManager.getSettings().autoScan : false;
        autoScanValue.textContent = autoScan ? 'On' : 'Off';
    }

    // Update Scan Speed display (from ScanManager)
    const speedValue = document.getElementById('setting-speed-value');
    if (speedValue) {
        const scanInterval = window.NarbeScanManager ? window.NarbeScanManager.getScanInterval() : 2000;
        speedValue.textContent = (scanInterval / 1000) + 's';
    }

    // Update Voice display (from VoiceManager)
    const voiceValue = document.getElementById('setting-voice-value');
    if (voiceValue) {
        if (window.NarbeVoiceManager) {
            const voice = window.NarbeVoiceManager.getCurrentVoice();
            voiceValue.textContent = voice ? window.NarbeVoiceManager.getVoiceDisplayName(voice) : 'Default';
        } else {
            voiceValue.textContent = 'Default';
        }
    }
}

loadGameSettings();

// Forward declarations for dice glow system (defined later after Three.js setup)
let focusedDieIndex = -1;
let updateDiceGlows = function() {}; // Will be overwritten
const originalDieColors = new Map();

const MODES = ['Free Throw', 'Yarkle', 'Fahtzee'];
let modeIndex = 0;

// --- Sound Effects System ---
// Uses SafeAudio (HTML5 Audio) instead of Web Audio API to avoid Electron crashes
const SoundFX = {
    initialized: false,

    init() {
        if (this.initialized) return;
        
        // Use SafeAudio if available (HTML5 Audio based - safe for Electron)
        if (window.SafeAudio) {
            // File-based sound
            window.SafeAudio.preload('roll', 'sounds/dice-roll.WAV');
            // Built-in synthesized sounds (no URL needed - SafeAudio generates them)
            window.SafeAudio.preload('select');
            window.SafeAudio.preload('hover');
            window.SafeAudio.preload('score');
            window.SafeAudio.preload('bust');
            window.SafeAudio.preload('bank');
            window.SafeAudio.preload('fahtzee');
            window.SafeAudio.preload('win');
            window.SafeAudio.preload('lose');
            this.initialized = true;
            console.log('[SoundFX] Using SafeAudio for sound effects');
        } else {
            console.warn('[SoundFX] SafeAudio not available');
        }
    },

    // Volume per sound (SafeAudio plays anything not listed at 1).
    // Under the TTS voice (2026-12-08): all were 1.
    level: { roll: 0.7, select: 0.61, score: 0.7, bust: 0.7, bank: 0.7, fahtzee: 0.41, win: 0.67, lose: 0.64 },

    play(type) {
        // Check if sound is disabled in settings
        if (!gameSettings.sound) return;
        
        // Use SafeAudio (auto-loads built-in sounds if not preloaded)
        if (window.SafeAudio) {
            window.SafeAudio.play(type, SoundFX.level[type]);
        }
    },
    
    setEnabled(enabled) {
        if (window.SafeAudio) {
            window.SafeAudio.setEnabled(enabled);
        }
    }
};

// Initialize sound on first user interaction
document.addEventListener('click', () => SoundFX.init(), { once: true });
document.addEventListener('keydown', () => SoundFX.init(), { once: true });

function showPopupText(text, type = 'score') {
    const el = document.createElement('div');
    el.className = `popup-text ${type}`;
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3000); // Cleanup
}

// --- TTS System (integrated with NarbeVoiceManager) ---
function speak(text, interrupt = true) {
    // Use NarbeVoiceManager if available - it handles ttsEnabled internally
    if (window.NarbeVoiceManager) {
        return window.NarbeVoiceManager.speak(text, interrupt);
    }

    // Fallback to basic speech synthesis
    if ('speechSynthesis' in window && text) {
        // Strip emojis from text
        const cleanText = text.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '');

        if (interrupt) {
            speechSynthesis.cancel();
        }
        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;
        speechSynthesis.speak(utterance);
    }
}

// Announce focused element
function announceElement(el) {
    if (!el) return;
    let text = el.getAttribute('aria-label') || el.textContent || el.innerText || '';
    // Clean up the text
    text = text.replace(/\s+/g, ' ').trim();
    if (text) {
        speak(text);
        if (gameSettings.sound) SoundFX.play('hover');
    }
}

// --- Settings UI Update ---
function updateSettingsUI() {
    // TTS status
    const ttsEl = document.getElementById('tts-status');
    if (ttsEl) ttsEl.textContent = gameSettings.tts ? 'On' : 'Off';

    // Voice display
    const voiceEl = document.getElementById('voice-display');
    if (voiceEl && window.NarbeVoiceManager) {
        const voices = window.NarbeVoiceManager.getVoices();
        const settings = window.NarbeVoiceManager.getSettings();
        if (voices && voices.length > 0) {
            const voice = voices[settings.voiceIndex];
            voiceEl.textContent = voice ? voice.name.split(' ')[0] : 'Default';
        } else {
            voiceEl.textContent = 'Default';
        }
    }

    // Auto Scan status
    const autoScanEl = document.getElementById('autoscan-status');
    if (autoScanEl && window.NarbeScanManager) {
        autoScanEl.textContent = window.NarbeScanManager.getSettings().autoScan ? 'On' : 'Off';
    }

    // Scan Speed display
    const speedEl = document.getElementById('scanspeed-display');
    if (speedEl && window.NarbeScanManager) {
        speedEl.textContent = (window.NarbeScanManager.getScanInterval() / 1000) + 's';
    }

    // Sound status
    const soundEl = document.getElementById('sound-status');
    if (soundEl) soundEl.textContent = gameSettings.sound ? 'On' : 'Off';
}

// --- Auto Scan Integration ---
let autoScanTimer = null;

function startAutoScan() {
    stopAutoScan();
    if (!window.NarbeScanManager) return;
    const scanSettings = window.NarbeScanManager.getSettings();
    if (!scanSettings.autoScan) return;

    autoScanTimer = setInterval(() => {
        // Pause auto scanning while user holds input
        if (inputState.spacePressed) return;

        moveScan(1);
    }, scanSettings.scanInterval);
}

function stopAutoScan() {
    if (autoScanTimer) {
        clearInterval(autoScanTimer);
        autoScanTimer = null;
    }
}

// Subscribe to scan manager changes
if (window.NarbeScanManager) {
    window.NarbeScanManager.subscribe(() => {
        if (window.NarbeScanManager.getSettings().autoScan) {
            startAutoScan();
        } else {
            stopAutoScan();
        }
        updateSettingsUI();
    });
    // Initial check
    if (window.NarbeScanManager.getSettings().autoScan) {
        startAutoScan();
    }
}

// --- Setup Scene ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x222222);

// Aspect ratio handling for the game area div
const gameArea = document.getElementById('game-area');
const camera = new THREE.PerspectiveCamera(35, gameArea.clientWidth / gameArea.clientHeight, 0.1, 100);
camera.position.set(0, 45, 1);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer(hubGraphics.rendererOptions({ antialias: true }));
renderer.setPixelRatio(hubGraphics.pixelRatio(1, gameArea.clientWidth, gameArea.clientHeight));
renderer.setSize(gameArea.clientWidth, gameArea.clientHeight);
renderer.shadowMap.enabled = !hubGraphics.isLightweight();
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
gameArea.appendChild(renderer.domElement);


// --- Lights ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(20, 40, 10);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.left = -25;
dirLight.shadow.camera.right = 25;
dirLight.shadow.camera.top = 25;
dirLight.shadow.camera.bottom = -25;
scene.add(dirLight);

// --- Physics World ---
const world = new CANNON.World({
    gravity: new CANNON.Vec3(0, -9.82 * 4, 0),
    allowSleep: true
});
world.defaultContactMaterial.contactEquationStiffness = 1e8; // Very stiff
world.defaultContactMaterial.contactEquationRelaxation = 3;
world.solver.iterations = 50; // High precision
world.solver.tolerance = 0.0001; 
world.solver.splitImpulse = true; // Prevents overlapping

// Materials
const groundMaterial = new CANNON.Material();
const diceMaterial = new CANNON.Material();

const groundDiceContact = new CANNON.ContactMaterial(groundMaterial, diceMaterial, {
    friction: 0.3,
    restitution: 0.3
});
world.addContactMaterial(groundDiceContact);

const diceDiceContact = new CANNON.ContactMaterial(diceMaterial, diceMaterial, {
    friction: 0.0, // Low friction between dice to prevent sticking/climbing
    restitution: 0.2
});
world.addContactMaterial(diceDiceContact);

// --- Floor ---
function createTableTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // Base background (Medium Gray for tinting)
    ctx.fillStyle = '#808080'; 
    ctx.fillRect(0,0,512,512);

    // Add noise/texture
    for (let i = 0; i < 60000; i++) {
        ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
        ctx.beginPath();
        ctx.arc(Math.random() * 512, Math.random() * 512, Math.random() * 2, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
        ctx.beginPath();
        ctx.arc(Math.random() * 512, Math.random() * 512, Math.random() * 2, 0, Math.PI * 2);
        ctx.fill();
    }
    
    // Add subtle grain/scratches
    ctx.strokeStyle = `rgba(0,0,0,0.03)`;
    ctx.lineWidth = 1;
    for(let i=0; i<1000; i++) {
        ctx.beginPath();
        const startX = Math.random()*512;
        const startY = Math.random()*512;
        ctx.moveTo(startX, startY);
        ctx.lineTo(startX + (Math.random()-0.5)*50, startY + (Math.random()-0.5)*50);
        ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 10); // Repeat texture nicely
    return tex;
}

const floorGeo = new THREE.PlaneGeometry(100, 100);
const floorMat = new THREE.MeshStandardMaterial({ 
    color: 0x2b572b, // Base Green (Brightened)
    map: createTableTexture(),
    roughness: 0.8,
    metalness: 0.1
});
window.floorMat = floorMat; // Expose for dynamic color changing
const floorMesh = new THREE.Mesh(floorGeo, floorMat);
floorMesh.rotation.x = -Math.PI / 2;
floorMesh.receiveShadow = true;
scene.add(floorMesh);

const floorBody = new CANNON.Body({
    type: CANNON.Body.STATIC,
    shape: new CANNON.Plane(),
    material: groundMaterial
});
floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
world.addBody(floorBody);

// --- Walls ---
// Constrain dice to stay within the visible area above the control bar
// Camera is at (0, 45, 1) looking at (0, 0, 0)
// The visible floor area depends on camera FOV and height
// With camera at y=45 and FOV=35, the visible area is roughly:
// - Left/Right: about ±12 units at z=0
// - Back (negative Z): about -8 units  
// - Front (positive Z toward camera): about +4 units (closer to camera = control bar area)

const wallDistX = 12;    // Left/right walls
const wallDistZBack = 8; // Back wall (far from camera)
const wallDistZFront = 3; // Front wall (close to camera - prevents dice going under control bar)

function createWall(x, z, w, h, rotationY) {
    const body = new CANNON.Body({
        type: CANNON.Body.STATIC,
        shape: new CANNON.Box(new CANNON.Vec3(w/2, 10, h/2)),
        material: groundMaterial
    });
    body.position.set(x, 5, z);
    if(rotationY) body.quaternion.setFromEuler(0, rotationY, 0);
    world.addBody(body);
}

// Back wall (far from camera, top of screen)
createWall(0, -wallDistZBack, 30, 1, 0); 
// Front wall (close to camera, bottom of screen - above control bar)
createWall(0, wallDistZFront, 30, 1, 0); 
// Left wall
createWall(-wallDistX, 0, 1, 20, 0); 
// Right wall
createWall(wallDistX, 0, 1, 20, 0); 


// --- Texture Generation ---
function createTexture(type, text, backgroundColor) {
    const cvs = document.createElement('canvas');
    cvs.width = 128;
    cvs.height = 128;
    const context = cvs.getContext('2d');

    context.fillStyle = backgroundColor || '#eeeeee';
    context.fillRect(0,0,128,128);

    context.strokeStyle = 'rgba(0,0,0,0.2)';
    context.lineWidth = 4;
    context.strokeRect(0,0,128,128);

    context.fillStyle = 'black';
    context.textAlign = 'center';
    context.textBaseline = 'middle';

    if (type === 'dot') {
        const num = parseInt(text);
        const r = 12;
        const c = 64;
        const q1 = 32;
        const q3 = 96;
        const drawDot = (x, y) => {
            context.beginPath(); context.arc(x,y,r,0,Math.PI*2); context.fill();
        };
        if(num===1) drawDot(c,c);
        if(num===2) { drawDot(q1,q1); drawDot(q3,q3); }
        if(num===3) { drawDot(q1,q1); drawDot(c,c); drawDot(q3,q3); }
        if(num===4) { drawDot(q1,q1); drawDot(q3,q1); drawDot(q1,q3); drawDot(q3,q3); }
        if(num===5) { drawDot(q1,q1); drawDot(q3,q1); drawDot(c,c); drawDot(q1,q3); drawDot(q3,q3); }
        if(num===6) { drawDot(q1,q1); drawDot(q3,q1); drawDot(q1,c); drawDot(q3,c); drawDot(q1,q3); drawDot(q3,q3); }
    } else if (type === 'd4_face') {
        // Text is an object {top, left, right}
        context.font = 'bold 30px Arial';
        context.fillStyle = 'black';
        context.textAlign = 'center';
        context.textBaseline = 'middle';

        // Helper to draw rotated text
        // UV Mapping: Top=(64, ~12), Left=(~12, ~115), Right=(~115, ~115)
        const drawNum = (num, x, y, rotation) => {
            context.save();
            context.translate(x, y);
            context.rotate(rotation);
            context.fillText(num, 0, 0);
            context.restore();
        };

        // Top Corner Number (Upright)
        drawNum(text.top, 64, 35, 0);

        // Left Corner Number (Rotated to be legible when this corner is top)
        // 120 degrees = 2.094 rad
        drawNum(text.left, 35, 95, 2.094); 

        // Right Corner Number
        drawNum(text.right, 93, 95, -2.094);

    } else {
        context.font = 'bold 36px Arial'; 
        let yPos = 80; // Default for triangular faces (D8, D10, D20)

        if (type === 'number_centered') {
            yPos = 64; // Center for D12 (pentagonal)
        }

        if (text == '6' || text == '9') {
             context.font = 'bold 30px Arial';
             context.fillText(text + '.', 64, yPos);
        } else {
             context.fillText(text, 64, yPos);
        }
    }
    return new THREE.CanvasTexture(cvs);
}

function alignUVs(geometry) {
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    // Map triangle vertices to roughly the center triangle of the texture
    for (let i = 0; i < pos.count; i += 3) {
         uv.setXY(i, 0.5, 0.9);   
         uv.setXY(i+1, 0.1, 0.1); 
         uv.setXY(i+2, 0.9, 0.1); 
    }
    geometry.attributes.uv.needsUpdate = true;
}

function alignFaceUVs(geometry, verticesPerFace) {
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    const tempVec = new THREE.Vector3();
    const centroid = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const up = new THREE.Vector3();
    const right = new THREE.Vector3();
    const diff = new THREE.Vector3();

    for (let i = 0; i < pos.count; i += verticesPerFace) {
        // 1. Calculate Centroid
        centroid.set(0,0,0);
        for(let j=0; j<verticesPerFace; j++) {
            tempVec.fromBufferAttribute(pos, i+j);
            centroid.add(tempVec);
        }
        centroid.divideScalar(verticesPerFace);

        // 2. Calculate Normal (using first triangle)
        const v0 = new THREE.Vector3().fromBufferAttribute(pos, i);
        const v1 = new THREE.Vector3().fromBufferAttribute(pos, i+1);
        const v2 = new THREE.Vector3().fromBufferAttribute(pos, i+2);
        normal.subVectors(v1, v0).cross(new THREE.Vector3().subVectors(v2, v0)).normalize();

        // 3. Define Tangent Space
        // Up = vector from centroid to first vertex (approx)
        up.subVectors(v0, centroid).normalize();
        right.crossVectors(normal, up).normalize();
        // Re-orthogonalize up
        up.crossVectors(right, normal).normalize();

        // 4. Project vertices to UV
        const scale = 0.8; // Scaling factor to fit in texture
        for(let j=0; j<verticesPerFace; j++) {
             tempVec.fromBufferAttribute(pos, i+j);
             diff.subVectors(tempVec, centroid);

             const u = 0.5 - (diff.dot(right) * scale);
             const v = diff.dot(up) * scale + 0.5;

             uv.setXY(i+j, u, v);
        }
    }
    geometry.attributes.uv.needsUpdate = true;
}

function createShapeFromGeometry(geo) {
    // Robust parsing by converting to non-indexed first
    if (geo.index) {
        geo = geo.toNonIndexed();
    }

    const pos = geo.attributes.position;
    const vertices = [];
    const keyToId = {};

    function getId(x, y, z) {
        // Merge vertices that are close enough (precision fix)
        const key = Math.round(x*100)+'_'+Math.round(y*100)+'_'+Math.round(z*100);
        if(keyToId[key] === undefined) {
            vertices.push(new CANNON.Vec3(x, y, z));
            keyToId[key] = vertices.length - 1;
        }
        return keyToId[key];
    }

    const faces = [];
    for(let i=0; i<pos.count; i+=3) {
        faces.push([
            getId(pos.getX(i), pos.getY(i), pos.getZ(i)),
            getId(pos.getX(i+1), pos.getY(i+1), pos.getZ(i+1)),
            getId(pos.getX(i+2), pos.getY(i+2), pos.getZ(i+2))
        ]);
    }

    // Create valid ConvexPolyhedron
    const shape = new CANNON.ConvexPolyhedron({ vertices: vertices, faces: faces });
    return shape;
}

function createDieMesh(type) {
    let geometry, shape, matArray = [];
    let color = '#fff';

    // Standard Dice Number Layouts (Approximate for standard manufacturing patterns)
    const valueMaps = {
        d8:  [1, 5, 2, 3, 4, 8, 6, 7],
        d10: [0, 8, 6, 4, 2, 1, 3, 5, 7, 9], 
        d12: [12, 5, 9, 6, 2, 10, 11, 3, 4, 8, 1, 7],
        d20: [20, 8, 14, 2, 10, 12, 16, 4, 18, 6, 15, 13, 9, 5, 17, 19, 11, 3, 7, 1]
    };

    if (type === 'd6') {
        color = '#eeeeee';
        geometry = new THREE.BoxGeometry(1.2, 1.2, 1.2);
        shape = new CANNON.Box(new CANNON.Vec3(0.6, 0.6, 0.6));
        const order = [1, 6, 2, 5, 3, 4];
        matArray = order.map(n => new THREE.MeshStandardMaterial({ 
            map: createTexture('dot', n, color), roughness: 0.2
        }));
    }
    else if (type === 'd4') {
        color = '#ffaaaa';
        const baseGeo = new THREE.TetrahedronGeometry(1.2);
        geometry = baseGeo.toNonIndexed();
        shape = createShapeFromGeometry(geometry);

        alignUVs(geometry);

        // Identify vertices to assign values 1, 2, 3, 4
        // A tetrahedron has 4 vertices. We map each spatial vertex to a number.
        const pos = geometry.attributes.position;
        const vertexValues = {}; 
        const vertexIds = [];
        let nextVal = 1;

        // Pass 1: Assign values to unique vertices
        const simVertices = [];
        for(let i=0; i<pos.count; i++) {
            const x = Math.round(pos.getX(i)*100);
            const y = Math.round(pos.getY(i)*100);
            const z = Math.round(pos.getZ(i)*100);
            const key = `${x},${y},${z}`;
            if(!vertexValues[key]) {
                const val = nextVal++;
                vertexValues[key] = val;
                simVertices.push({ x: x/100, y: y/100, z: z/100, value: val });
            }
            vertexIds[i] = vertexValues[key];
        }
        geometry.userData = { simVertices };

        // Pass 2: Create materials for each face
        // Each face has 3 vertices (Top, Left, Right in UV mapping)
        // We draw the number associated with that vertex at that position.
        for(let i=0; i<pos.count; i+=3) {
            geometry.addGroup(i, 3, i/3);
            const vTop = vertexIds[i];
            const vLeft = vertexIds[i+1];
            const vRight = vertexIds[i+2];

            matArray.push(new THREE.MeshStandardMaterial({ 
                map: createTexture('d4_face', { top: vTop, left: vLeft, right: vRight }, color) 
            }));
        }
    }
    else if (type === 'd8') {
        color = '#aaaaff';
        const baseGeo = new THREE.OctahedronGeometry(1);
        geometry = baseGeo.toNonIndexed();
        shape = createShapeFromGeometry(geometry);

        alignUVs(geometry);
        const nums = valueMaps.d8; // Use standard map
        const pos = geometry.attributes.position;
        for(let i=0; i<pos.count/3; i++){
            geometry.addGroup(i*3, 3, i);
            matArray.push(new THREE.MeshStandardMaterial({ map: createTexture('number', nums[i%8], color) }));
        }
    }
    else if (type === 'd10') {
        color = '#ffccff';
        const vertices = [];
        vertices.push(0, 1.2, 0); vertices.push(0, -1.2, 0); // Poles
        for(let i=0; i<5; i++){ const a = (i/5)*Math.PI*2; vertices.push(Math.sin(a), 0, Math.cos(a)); } // Equator
        const indices = [];
        for(let i=0; i<5; i++){
            const next = (i+1)%5;
            indices.push(0, 2+i, 2+next); 
            indices.push(1, 2+next, 2+i);
        }
        const baseGeo = new THREE.PolyhedronGeometry(vertices, indices, 1, 0);
        geometry = baseGeo.toNonIndexed();
        shape = createShapeFromGeometry(geometry);

        alignUVs(geometry);
        const pos = geometry.attributes.position;
        for(let i=0; i<10; i++){
            geometry.addGroup(i*3, 3, i);
            matArray.push(new THREE.MeshStandardMaterial({ map: createTexture('number', valueMaps.d10[i].toString(), color) }));
        }
    }
    else if (type === 'd12') {
        color = '#ffcc88';
        const baseGeo = new THREE.DodecahedronGeometry(0.9);
        geometry = baseGeo.toNonIndexed();
        shape = createShapeFromGeometry(geometry);

        // D12 has pentagonal faces. Three.js splits each into 3 triangles (9 vertices).
        // We use a planar projection to map the whole pentagon to the texture once.
        alignFaceUVs(geometry, 9); 

        for(let i=0; i<12; i++) {
             geometry.addGroup(i * 9, 9, i);
             matArray.push(new THREE.MeshStandardMaterial({ map: createTexture('number_centered', valueMaps.d12[i].toString(), color) }));
        }
    }
    else if (type === 'd20') {
        color = '#ffff88';
        const baseGeo = new THREE.IcosahedronGeometry(0.9);
        geometry = baseGeo.toNonIndexed();
        shape = createShapeFromGeometry(geometry);

        alignUVs(geometry);
        const pos = geometry.attributes.position;
        for(let i=0; i<20; i++) {
            geometry.addGroup(i * 3, 3, i);
            matArray.push(new THREE.MeshStandardMaterial({ map: createTexture('number', valueMaps.d20[i].toString(), color) }));
        }
    }

    const mesh = new THREE.Mesh(geometry, matArray);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // Allow raycasting
    mesh.userData = { type: 'die', body: shape, diceType: type };
    if (geometry.userData && geometry.userData.simVertices) {
        mesh.userData.simVertices = geometry.userData.simVertices;
    }

    const edges = new THREE.EdgesGeometry(geometry);
    const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial( { color: 0x000000, transparent: true, opacity: 0.3 } ) );
    mesh.add(line);

    const body = new CANNON.Body({
        mass: 5, 
        shape: shape,
        material: diceMaterial,
        linearDamping: 0.5, 
        angularDamping: 0.5,
        sleepSpeedLimit: 0.5, 
        sleepTimeLimit: 0.5
    });
    // Ensure bounds are updated
    shape.updateBoundingSphereRadius();

    return { mesh, body };
}

// --- Logic Refactored ---
const diceObjects = [];

// Expose addDie to global for UI
appState.addDie = (type) => {
    appState.diceConfig[type]++;
    updateUI();
    SoundFX.play('select');

    // Immediately spawn the die if in Free Throw mode
    if (appState.gameMode === 'Free Throw') {
        spawnSingleDie(type);
        updateCameraPosition();
    }

    speak(`Added ${type}`);
};

// Spawn a single die into the scene (for adding dice)
function spawnSingleDie(type) {
    const obj = createDieMesh(type);
    scene.add(obj.mesh);
    world.addBody(obj.body);
    diceObjects.push(obj);

    // Position it high up and random spread
    const spread = 2;
    obj.body.position.set(
        (Math.random()-0.5)*spread, 
        15 + diceObjects.length * 2, // Drop from height based on count
        (Math.random()-0.5)*spread
    );

    // Give it a little spin
    const spin = 5;
    obj.body.angularVelocity.set(Math.random()*spin, Math.random()*spin, Math.random()*spin);
    obj.body.quaternion.setFromEuler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);
}

function updateCameraPosition() {
     // 1 die = 15 height, 10 dice = 35 height (roughly)
     // Count total dice
     const count = diceObjects.length || 1;
     const targetHeight = 12 + (count * 2.5);
     const clampedHeight = Math.min(Math.max(targetHeight, 15), 60);

     // Smooth lerp would be nice but direct set is fine for now
     camera.position.set(0, clampedHeight, 1);
     camera.lookAt(0, 0, 0);
}

// Expose functions for inline HTML handlers
window.setAppState = setAppState;
window.throwDice = throwDice;
window.clearDice = () => {
     for(let key in appState.diceConfig) appState.diceConfig[key] = 0;
     updateUI();
     clearSceneDice();
     SoundFX.play('select');
     speak('Cleared all dice');
};

function updateUI() {
    // Update counts in menu
    for(let key in appState.diceConfig) {
        const el = document.getElementById('count-' + key);
        if(el) {
            el.textContent = appState.diceConfig[key];
            // Fix TTS reading "D200" instead of "D20 count 0"
            if(el.parentElement && el.parentElement.tagName === 'BUTTON') {
                 // Insert space between type and count for better reading, e.g. "D4 0"
                 // Or use full description
                 const label = key.toUpperCase().replace('D', 'D ') + ', ' + appState.diceConfig[key];
                 el.parentElement.setAttribute('aria-label', label);
            }
        }
    }

    // Update Mode Display
    const modeDisplay = document.getElementById('mode-display');
    if(modeDisplay) modeDisplay.textContent = appState.gameMode;

    const playerCount = document.getElementById('player-count');
    if(playerCount) playerCount.textContent = appState.players;
}

function clearSceneDice() {
    diceObjects.forEach(obj => {
        scene.remove(obj.mesh);
        world.removeBody(obj.body);
    });
    diceObjects.length = 0;
    const halo = document.getElementById('scan-halo');
    if(halo) halo.style.display = 'none';
}

function throwDice() {
    clearSceneDice();

    const types = [];
    for(let key in appState.diceConfig) {
        for(let i=0; i<appState.diceConfig[key]; i++) types.push(key);
    }
    if(types.length === 0) { types.push('d6'); appState.diceConfig['d6'] = 1; updateUI(); }

    updateCameraPosition();

    // Adjust camera height based on count handled by updateCameraPosition() actually
    // But we need to make sure types.length matches what updateCameraPosition reads (diceObjects)
    // But here diceObjects is empty!
    // So we can manually set it or just let it update as we add.

    // Better: use types.length to preemptively set camera
    const targetHeight = 12 + (types.length * 2.5);
    camera.position.set(0, Math.min(Math.max(targetHeight, 15), 60), 1);
    camera.lookAt(0, 0, 0);

    types.forEach((type, index) => {
        const obj = createDieMesh(type);
        scene.add(obj.mesh);
        world.addBody(obj.body);
        diceObjects.push(obj);

        // Constrain spawn to visible area (walls at x=±12, z=-8 to +3)
        const spreadX = 6; 
        const spreadZ = 4;
        const xPos = (Math.random()-0.5) * spreadX;
        const zPos = (Math.random()-0.5) * spreadZ - 1; // Bias toward center
        obj.body.position.set(xPos, 5 + index * 2.5, zPos);

        // Reduced force to keep dice in bounds
        const force = 10;
        obj.body.applyImpulse(
            new CANNON.Vec3((Math.random()-0.5)*force, force * 0.8, (Math.random()-0.5)*force * 0.5),
            new CANNON.Vec3(0,0,0)
        );

        const spin = 10;
        obj.body.angularVelocity.set(Math.random()*spin, Math.random()*spin, Math.random()*spin);
        obj.body.quaternion.setFromEuler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);

        // Play roll sound for each die (staggered slightly for realism)
        setTimeout(() => SoundFX.play('roll'), index * 60 + Math.random() * 40);
    });

    // Announce result after dice settle
    setTimeout(() => {
        if (appState.gameMode === 'Free Throw' && diceObjects.length > 0) {
            // Read and announce results
            let total = 0;
            const results = [];
            diceObjects.forEach(obj => {
                const val = readDieValueGeneric(obj);
                results.push(val);
                total += val;
            });
            const resultStr = results.join(', ');
            speak(`You rolled ${resultStr}. Total: ${total}`);
            document.getElementById('instructions').textContent = `Rolled: ${resultStr} (Total: ${total})`;
        }
    }, 2500);
}

const VALUE_MAPS = {
    d8:  [1, 5, 2, 3, 4, 8, 6, 7],
    d10: [0, 8, 6, 4, 2, 1, 3, 5, 7, 9], 
    d12: [12, 5, 9, 6, 2, 10, 11, 3, 4, 8, 1, 7],
    d20: [20, 8, 14, 2, 10, 12, 16, 4, 18, 6, 15, 13, 9, 5, 17, 19, 11, 3, 7, 1]
};

// Generic die value reader (Updated for real physics readout)
function readDieValueGeneric(diceObj) {
    const type = diceObj.mesh.userData.diceType || 'd6';
    if (type === 'd6') return readDieValue(diceObj);

    const mesh = diceObj.mesh;
    const worldUp = new THREE.Vector3(0, 1, 0);

    // D4: Highest vertex matches the upright number
    if (type === 'd4') {
        const vertices = mesh.userData.simVertices; 
        if (!vertices) return 1;

        let maxY = -Infinity;
        let bestVal = 1;
        const vector = new THREE.Vector3();

        vertices.forEach(v => {
            vector.set(v.x, v.y, v.z).applyMatrix4(mesh.matrixWorld);
            if (vector.y > maxY) {
                maxY = vector.y;
                bestVal = v.value;
            }
        });
        return bestVal;
    }

    // Other Polyhedra: Face Normal closest to Up (0,1,0)
    const map = VALUE_MAPS[type];
    if (!map) return 1;

    const geometry = mesh.geometry;
    const pos = geometry.attributes.position;
    const stride = (type === 'd12') ? 9 : 3;
    const numFaces = map.length;

    let bestDot = -Infinity;
    let bestVal = 1;

    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const cb = new THREE.Vector3();
    const ab = new THREE.Vector3();

    for (let i = 0; i < numFaces; i++) {
        // Get first triangle of the face
        const idx = i * stride;
        vA.fromBufferAttribute(pos, idx);
        vB.fromBufferAttribute(pos, idx+1);
        vC.fromBufferAttribute(pos, idx+2);

        // Compute Normal
        cb.subVectors(vC, vB);
        ab.subVectors(vA, vB);
        cb.cross(ab).normalize();

        // Transform to World
        cb.transformDirection(mesh.matrixWorld);

        const dot = cb.dot(worldUp);
        if (dot > bestDot) {
            bestDot = dot;
            bestVal = map[i];
        }
    }
    return bestVal;
}

// 3D dice rolling for Yarkle/Fahtzee (d6 only)
// heldData: array of { index: number, value: number } for dice to KEEP visual
function throw3DDice(numDice, heldData = [], callback) {
    // Clear existing dice
    clearSceneDice();

    // Clear saved original colors for new dice
    originalDieColors.clear();

    // Re-create Held/Locked Dice
    const lockedIndices = heldData.map(d => d.index);

    heldData.forEach(d => {
        const obj = createDieMesh('d6');
        scene.add(obj.mesh);
        world.addBody(obj.body);
        diceObjects.push(obj); // We need them in array to match indices
        // Hack: we need diceObjects to be sorted by index eventually?
        // throw3DDice logic relied on diceMap.
        // Let's attach metadata.
        obj.mesh.userData.originalIndex = d.index;

        // Position in "Held Zone"
        // Put held dice at the back of the visible area (negative Z)
        // Back wall is at z=-8, so we place held dice at z=-6
        const spread = 2.0;
        const xPos = (d.index - numDice/2) * spread;

        obj.body.position.set(xPos, 1.0, -6);
        obj.body.velocity.set(0,0,0);
        obj.body.angularVelocity.set(0,0,0);
        obj.body.type = CANNON.Body.STATIC; // Freeze them
        obj.body.mass = 0;
        obj.body.updateMassProperties();

        // Set Face Up
        const rot = {
            1: new THREE.Euler(0, 0, Math.PI/2),
            6: new THREE.Euler(0, 0, -Math.PI/2),
            2: new THREE.Euler(0, 0, 0),
            5: new THREE.Euler(Math.PI, 0, 0),
            3: new THREE.Euler(-Math.PI/2, 0, 0),
            4: new THREE.Euler(Math.PI/2, 0, 0)
        };
        if (rot[d.value]) {
            obj.mesh.quaternion.setFromEuler(rot[d.value]);
            obj.body.quaternion.copy(obj.mesh.quaternion);
        }
    });

    // Set camera for dice viewing
    const targetHeight = 12 + (numDice * 2);
    const clampedHeight = Math.min(Math.max(targetHeight, 15), 35);
    camera.position.set(0, clampedHeight, 1);
    camera.lookAt(0, 0, 0);

    // Create dice for rolling
    const diceMap = []; // maps diceObjects index (of ROLLING dice) to original index
    for (let i = 0; i < numDice; i++) {
        if (lockedIndices.includes(i)) continue;

        const obj = createDieMesh('d6');
        scene.add(obj.mesh);
        world.addBody(obj.body);
        diceObjects.push(obj);
                obj.mesh.userData.originalIndex = i;
        diceMap.push(i); // This works if we iterate diceObjects and filter?
        // Actually diceObjects now contains mixed (held and rolling).

        // Use random rotation to ensure variety in rolls
        obj.mesh.rotation.set(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);

        // Spread dice across the area - constrain to visible bounds
        // Walls are at x=±12, z=-8 to z=+3
        const spreadX = 8; // Stay within ±8 on X
        const xPos = (i - numDice/2) * 1.5 + (Math.random() - 0.5) * 2;
        // Keep Z between -4 and +1 (middle of play area)
        const zPos = (Math.random() - 0.5) * 3 - 1;
        obj.body.position.set(
            Math.max(-spreadX, Math.min(spreadX, xPos)), 
            8 + Math.random() * 2, 
            zPos
        );

        // Reduced force to prevent dice from bouncing too far
        const force = 8;
        obj.body.applyImpulse(
            new CANNON.Vec3((Math.random()-0.5)*force, force, (Math.random()-0.5)*force),
            new CANNON.Vec3(0,0,0)
        );

        const spin = 15;
        obj.body.angularVelocity.set(Math.random()*spin, Math.random()*spin, Math.random()*spin);
        obj.body.quaternion.setFromEuler(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);

        // Play roll sound per die, slightly staggered
        setTimeout(() => SoundFX.play('roll'), i * 60 + Math.random() * 40);
    }

    // Wait for dice to settle and read results
    setTimeout(() => {
        const results = new Array(numDice).fill(0);

        // Sort objects by original index so array order matches logic order?
        // Or just read using userData.originalIndex
        diceObjects.forEach((obj) => {
            const idx = obj.mesh.userData.originalIndex;
            if (idx !== undefined && idx < numDice) {
                // If it's held (static), value is already known, but reading it physically is safer/consistent
                // Since we set it physically static, readDieValue should return the correct value!
                results[idx] = readDieValue(obj);
            }
        });

        if (callback) callback(results);
    }, 2000); 
}

// Read the top face value of a d6
// BoxGeometry face order: +X(1), -X(6), +Y(2), -Y(5), +Z(3), -Z(4)
function readDieValue(diceObj) {
    // Get the world up vector and transform to local space
    const worldUp = new THREE.Vector3(0, 1, 0);
    const invQuat = diceObj.mesh.quaternion.clone().invert();
    const localUp = worldUp.clone().applyQuaternion(invQuat);

    // d6 face normals in local space and their values
    // Based on: order = [1, 6, 2, 5, 3, 4] for +X, -X, +Y, -Y, +Z, -Z
    const faceNormals = [
        { normal: new THREE.Vector3(1, 0, 0), value: 1 },   // +X
        { normal: new THREE.Vector3(-1, 0, 0), value: 6 },  // -X
        { normal: new THREE.Vector3(0, 1, 0), value: 2 },   // +Y
        { normal: new THREE.Vector3(0, -1, 0), value: 5 },  // -Y
        { normal: new THREE.Vector3(0, 0, 1), value: 3 },   // +Z
        { normal: new THREE.Vector3(0, 0, -1), value: 4 }   // -Z
    ];

    let maxDot = -Infinity;
    let result = 1;
    for (const face of faceNormals) {
        const dot = localUp.dot(face.normal);
        if (dot > maxDot) {
            maxDot = dot;
            result = face.value;
        }
    }
    return result;
}

// --- Interaction Handlers ---
// Handlers are now attached via onclick in HTML for better dynamic control
/*
document.getElementById('throwBtn').addEventListener('click', throwDice);
document.getElementById('clearBtn').addEventListener('click', () => {
     for(let key in appState.diceConfig) appState.diceConfig[key] = 0;
     updateUI();
     clearSceneDice();
});
document.getElementById('pauseBtn').addEventListener('click', () => {
     setAppState('PAUSE');
});
*/

// Ensure pause btn (if using ID) has handler if not inline
const pauseBtn = document.getElementById('pauseBtn');
if(pauseBtn && !pauseBtn.getAttribute('onclick')) {
    pauseBtn.addEventListener('click', () => setAppState('PAUSE'));
}

// --- Input Manager & State Machine ---
function setAppState(newState) {
    // Store previous state before changing (for resume logic)
    appState.previousState = appState.state;
    appState.state = newState;

    // Clear instructions text (score display for Free Throw)
    const instructions = document.getElementById('instructions');
    if (instructions) instructions.textContent = '';

    // Hide everything first
    document.getElementById('menu-layer').classList.add('hidden');
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('setup-panel').classList.add('hidden');
    document.getElementById('pause-menu').classList.add('hidden');
    document.getElementById('settings-menu').classList.add('hidden');
    document.getElementById('rules-freethrow').classList.add('hidden');
    document.getElementById('rules-yarkle').classList.add('hidden');
    document.getElementById('rules-fahtzee').classList.add('hidden');

    const ui = document.getElementById('ui-container');
    ui.classList.add('hidden');
    ui.style.display = 'none'; // Explicitly hide

    // Reset scan Index whenever we change screens
    // Menus open with nothing highlighted (-1) - the first Space highlights the first item.
    // In-game controls still start on the first item.
    appState.scanIndex = (newState === 'GAME') ? 0 : -1;
    // Restart auto scan so its first tick comes a full interval after a menu opens
    if (newState !== 'GAME') startAutoScan();

    if (newState === 'MENU') {
        // STOP GAME AND RESET
        if (window.stopAllGameLogic) window.stopAllGameLogic();

        document.getElementById('menu-layer').classList.remove('hidden');
        document.getElementById('main-menu').classList.remove('hidden');
        speak("Benny's Dice. Use space to scan, enter to select.");
    } else if (newState === 'SETUP') {
        document.getElementById('menu-layer').classList.remove('hidden');
        document.getElementById('setup-panel').classList.remove('hidden');
        speak("Game Setup");
    } else if (newState === 'PAUSE') {
        document.getElementById('menu-layer').classList.remove('hidden');
        document.getElementById('pause-menu').classList.remove('hidden');
        speak("Game Paused");
    } else if (newState === 'SETTINGS') {
        document.getElementById('menu-layer').classList.remove('hidden');
        document.getElementById('settings-menu').classList.remove('hidden');
        updateSettingsDisplay();
        speak("Settings");
    } else if (newState === 'RULES') {
        document.getElementById('menu-layer').classList.remove('hidden');

        // Show appropriate rules panel
        let rulesId = 'rules-freethrow';
        if (appState.gameMode === 'Yarkle') {
            rulesId = 'rules-yarkle';
        } else if (appState.gameMode === 'Fahtzee') {
            rulesId = 'rules-fahtzee';
        }
        const rulesEl = document.getElementById(rulesId);
        rulesEl.classList.remove('hidden');

        // Read the full rules text
        speak(rulesEl.innerText, true); // true = interrupt current speech

        // Don't speak the button focus immediately, so rules can be heard
        refreshScanFocus(false);
        return; // Exit early to avoid refreshScanFocus() call at end of function
    } else if (newState === 'GAME') {
        const ui = document.getElementById('ui-container');
        ui.classList.remove('hidden');
        ui.style.display = 'flex'; // Force flex display

        // Switch controls based on Game Mode
        document.querySelectorAll('.game-controls-set').forEach(el => {
            el.classList.add('hidden');
            el.style.display = 'none'; // Force hide
        });

        let modeId = 'controls-Fahtzee'; // Default
        if (appState.gameMode === 'Free Throw') modeId = 'controls-Free-Throw';
        else if (appState.gameMode === 'Yarkle') modeId = 'controls-Yarkle';

        const activeControls = document.getElementById(modeId);
        if(activeControls) {
            activeControls.classList.remove('hidden');
            activeControls.style.display = 'flex'; // Force show
        }

        // Force resize now that UI is visible
        setTimeout(handleResize, 50);

        // Only initialize game if we're not resuming from pause
        const isResuming = (appState.previousState === 'PAUSE');

        console.log('[setAppState] GAME state, previousState:', appState.previousState, 'isResuming:', isResuming, 'gameMode:', appState.gameMode);

        // Initialize game based on mode (only if not resuming)
        if (!isResuming) {
            if (appState.gameMode === 'Yarkle') {
                initYarkle();
                // Speech handled by initiative roll
            } else if (appState.gameMode === 'Fahtzee') {
                initFahtzee();
                // Speech handled by initiative roll
            } else if (appState.gameMode === 'Free Throw') {
                // Free Throw mode - use 3D dice
                // Ensure at least one d6 if config is empty
                let hasDice = false;
                for(let k in appState.diceConfig) if(appState.diceConfig[k]>0) hasDice=true;
                if(!hasDice) appState.diceConfig['d6'] = 1;

                updateUI();
                throwDice(); // Always throw on entering game mode
                speak("Free Throw! Rolling dice.");
                SoundFX.play('roll');
            }
        }
    }

    refreshScanFocus();
}

// Action Handlers for Menu
function handleMenuAction(action) {
    SoundFX.play('select');

    if (action === 'toggle-mode') {
        modeIndex = (modeIndex + 1) % MODES.length;
        appState.gameMode = MODES[modeIndex];
        updateUI();
        speak(appState.gameMode);
    }
    if (action === 'toggle-players') {
        appState.players = (appState.players % 4) + 1;
        updateUI();
        speak(appState.players + " players");
    }
    if (action === 'play') {
        // If Yarkle or Fahtzee, go to Setup first to choose players
        if (appState.gameMode === 'Yarkle' || appState.gameMode === 'Fahtzee') {
            setAppState('SETUP');
        } else {
            // Show rules first for Free Throw (or straight to game?)
            // Free Throw usually doesn't need setup
             setAppState('RULES');
        }
    }
    if (action === 'settings') {
        setAppState('SETTINGS');
    }
    if (action === 'toggle-tts') {
        if (window.NarbeVoiceManager) {
            const newState = window.NarbeVoiceManager.toggleTTS();
            updateSettingsDisplay();
            // Temporarily enable to speak the status
            const origState = window.NarbeVoiceManager.getSettings().ttsEnabled;
            if (!origState) window.NarbeVoiceManager.updateSettings({ ttsEnabled: true });
            speak(newState ? "Speech on" : "Speech off");
            if (!origState) window.NarbeVoiceManager.updateSettings({ ttsEnabled: origState });
        }
    }
    if (action === 'toggle-sound') {
        gameSettings.sound = !gameSettings.sound;
        updateSettingsDisplay();
        speak(gameSettings.sound ? "Sound effects on" : "Sound effects off");
        saveSettings();
    }
    if (action === 'toggle-autoscan') {
        if (window.NarbeScanManager) {
            window.NarbeScanManager.toggleAutoScan();
            updateSettingsDisplay();
            const autoScan = window.NarbeScanManager.getSettings().autoScan;
            speak(autoScan ? "Auto scan on" : "Auto scan off");
        }
    }
    if (action === 'cycle-speed') {
        if (window.NarbeScanManager) {
            window.NarbeScanManager.cycleScanSpeed();
            updateSettingsDisplay();
            const scanInterval = window.NarbeScanManager.getScanInterval();
            speak("Scan speed " + (scanInterval / 1000) + " seconds");
        }
    }
    if (action === 'cycle-voice') {
        if (window.NarbeVoiceManager) {
            window.NarbeVoiceManager.cycleVoice();
            updateSettingsDisplay();
            const voice = window.NarbeVoiceManager.getCurrentVoice();
            const displayName = voice ? window.NarbeVoiceManager.getVoiceDisplayName(voice) : 'Default';
            speak("Voice " + displayName);
        }
    }
    if (action === 'cycle-graphics') { hubGraphics.cycle(); speak(hubGraphics.label()); }
    if (action === 'back-from-settings') {
        setAppState(appState.previousState || 'MENU');
    }
    if (action === 'exit') {
        // Navigate back to bennyshub
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({ action: 'focusBackButton' }, '*');
        } else {
            location.href = '../../../index.html';
        }
    }
    if (action === 'start-game') {
        setAppState('RULES'); // Show rules before game
    }
    if (action === 'start-after-rules') {
        SoundFX.play('score');
        speak("Game Started");
        setAppState('GAME');
        // Note: initGameMode is called inside setAppState('GAME')
    }
    if (action === 'back-from-setup') {
        SoundFX.play('select');
        setAppState('MENU');
    }
    if (action === 'resume-game') {
        SoundFX.play('select');
        setAppState('GAME');
    }
    if (action === 'confirm-quit') {
        // Return to Main Menu
        setAppState('MENU');
    }
    if (action === 'request-help') {
        // Pause menu "Help" item - just speak the request, do not change state
        NarbeCommunicationSpeech.help(() => speak("I need help"));
    }
}

// --- Scanning System ---
function getFocusables() {
     if (appState.state === 'MENU') {
         return Array.from(document.querySelectorAll('#main-menu .menu-item'));
     }
     if (appState.state === 'SETUP') {
         return Array.from(document.querySelectorAll('#setup-panel .menu-item'));
     }
     if (appState.state === 'PAUSE') {
         return Array.from(document.querySelectorAll('#pause-menu .menu-item'));
     }
     if (appState.state === 'SETTINGS') {
         return Array.from(document.querySelectorAll('#settings-menu .menu-item'));
     }
     if (appState.state === 'RULES') {
         // Rules screen - just the start button
         let rulesId = 'rules-freethrow';
         if (appState.gameMode === 'Yarkle') rulesId = 'rules-yarkle';
         else if (appState.gameMode === 'Fahtzee') rulesId = 'rules-fahtzee';
         return Array.from(document.querySelectorAll(`#${rulesId} .start-btn`));
     }
     if (appState.state === 'GAME') {
         // During initiative phase or rolling, no controls are scannable
         if (appState.initiativePhase || appState.isRolling) {
             return [];
         }

         // In game, we cycle dice first (for Yarkle/Fahtzee), then action buttons
         let elements = [];

         // Check if player has rolled this turn - only allow dice selection AFTER rolling
         let hasRolledThisTurn = false;
         let isPlayerTurn = true;

         if (appState.gameMode === 'Yarkle' && window.yarkleState) {
             hasRolledThisTurn = window.yarkleState.hasRolled;
             isPlayerTurn = window.yarkleState.isPlayerTurn;
         } else if (appState.gameMode === 'Fahtzee' && window.fahtzeeState) {
             hasRolledThisTurn = window.fahtzeeState.rollsLeft < 3; // Has rolled if less than 3 rolls left
             isPlayerTurn = window.fahtzeeState.isPlayerTurn;
         }

         // If it is NOT the player's turn (i.e. CPU turn), disable scanning
         if (!isPlayerTurn) {
             return [];
         }

         // Only include dice overlays if it's player's turn AND they have rolled,
         // BUT EXCLUDE Yarkle since it uses auto-hold now.
         let diceOverlays = [];
         if (appState.gameMode === 'Fahtzee' && isPlayerTurn && hasRolledThisTurn) {
             diceOverlays = Array.from(document.querySelectorAll('#dice-overlays [data-scan="true"]'));
         }

         // Get visible control set buttons
         let modeId = 'controls-Free-Throw';
         if (appState.gameMode === 'Yarkle') modeId = 'controls-Yarkle';
         else if (appState.gameMode === 'Fahtzee') modeId = 'controls-Fahtzee';

         const controlSet = document.getElementById(modeId);
         if (controlSet) {
             // Before rolling, only show Roll and Pause buttons
             if ((appState.gameMode === 'Yarkle' || appState.gameMode === 'Fahtzee') && isPlayerTurn && !hasRolledThisTurn) {
                 // Only Roll and Pause are scannable before first roll
                 const rollBtn = controlSet.querySelector('#yarkleRollBtn, #fahtzeeRollBtn');
                 const pauseBtn = controlSet.querySelector('#yarklePauseBtn, #fahtzeePauseBtn');
                 if (rollBtn) elements.push(rollBtn);
                 if (pauseBtn) elements.push(pauseBtn);
             } else {
                 // For Fahtzee, we want buttons FIRST, then dice (so user stays on Roll easily)
                 // For others, order doesn't matter much or dice aren't scanned

                 const controls = Array.from(controlSet.querySelectorAll('[data-scan="true"]'));
                 elements = elements.concat(controls);
             }
         }

         // Append dice last (specifically for Fahtzee)
         if (diceOverlays.length > 0) {
             elements = elements.concat(diceOverlays);
         }

         return elements;
     }
     if (appState.state === 'FAHTZEE_SCORE') {
         // Scorecard selection
         return Array.from(document.querySelectorAll('#fahtzee-categories .fahtzee-cat:not(.used), #fahtzee-cancel-score'));
     }
     return [];
}

function resetTableColor() {
    const defaultColor = 0x2b572b; // Green
    if (window.floorMat) window.floorMat.color.setHex(defaultColor);
    if (window.scene) window.scene.background = new THREE.Color(defaultColor);
}

function refreshScanFocus(shouldSpeak = true) {
    const targets = getFocusables();
    // Clear all focus
    document.querySelectorAll('.focused').forEach(el => el.classList.remove('focused'));

    // Clear dice focus
    focusedDieIndex = -1;
    updateDiceGlows();

    if (targets.length === 0) return;

    // Nothing highlighted yet (a menu just opened): show no focus and announce nothing
    if (appState.scanIndex < 0) {
        resetTableColor();
        return;
    }

    if (appState.scanIndex >= targets.length) appState.scanIndex = 0;

    const target = targets[appState.scanIndex];
    target.classList.add('focused');

    // Dynamic background based on button function
    // Roll: Green, Bank/Score: Blue, Pause: Gray
    const rollIds = ['yarkleRollBtn', 'fahtzeeRollBtn'];
    const bankIds = ['yarkleBankBtn', 'yarkleScoreBtn', 'fahtzeeScoreBtn']; 
    const pauseIds = ['yarklePauseBtn', 'fahtzeePauseBtn', 'pauseBtn'];

    // Using exact colors from buttons
    let bgColor = 0x2b572b; // Restore to default floor color (Greenish) if none
    
    // Check for ID match first
    if (target.id) {
        if (rollIds.includes(target.id)) bgColor = 0x2b572b; // Green
        else if (bankIds.includes(target.id)) bgColor = 0x002e8a; // Blue
        else if (pauseIds.includes(target.id)) bgColor = 0x555555; // Gray (Lighter)
        else if (target.id.startsWith('die-overlay-')) bgColor = 0x2b572b; // Scanning dice -> Green
    } 
    // Fallback to text matching
    else if (target.textContent) {
        const text = target.textContent.toUpperCase();
        if (text.includes('ROLL')) bgColor = 0x2b572b;
        else if (text.includes('TAKE') || text.includes('BANK')) bgColor = 0x002e8a;
        else if (text.includes('PAUSE')) bgColor = 0x555555;
    }

    // Apply to Three.js scene background AND Floor Material
    if (window.scene) {
        window.scene.background = new THREE.Color(bgColor);
    }
    if (window.floorMat) {
        window.floorMat.color.setHex(bgColor);
    }

    // Check if this is a dice overlay
    if (target.id && target.id.startsWith('die-overlay-')) {
        const dieIdx = parseInt(target.id.replace('die-overlay-', ''));
        focusedDieIndex = dieIdx;
        updateDiceGlows();
    }

    // Announce the focused element
    if (shouldSpeak) {
        announceElement(target);
    }
}

function activateFocused() {
    const targets = getFocusables();
    if (appState.scanIndex < 0 || appState.scanIndex >= targets.length) return; // nothing highlighted
    const target = targets[appState.scanIndex];

    // Visual and audio feedback
    target.classList.add('active');
    SoundFX.play('select');
    setTimeout(() => target.classList.remove('active'), 200);

    if (target.dataset.action) {
        handleMenuAction(target.dataset.action);
    } else {
        target.click(); // Standard click for buttons
    }
}

function moveScan(direction) {
    const targets = getFocusables();
    if (targets.length === 0) return;
    if (appState.scanIndex < 0) {
        // Nothing highlighted yet: forward lands on the first item, backward on the last
        appState.scanIndex = direction > 0 ? 0 : targets.length - 1;
    } else {
        appState.scanIndex = (appState.scanIndex + direction + targets.length) % targets.length;
    }
    refreshScanFocus();
}

function onSpaceShortPress() {
    moveScan(1);
}

function onSpaceLongPress() {
    // Speak and move backward immediately
    // if (window.NarbeVoiceManager) window.NarbeVoiceManager.speak('Backwards scanning');
    moveScan(-1);
    // Get speed from manager if available
    const speed = (window.NarbeScanManager) ? window.NarbeScanManager.getScanInterval() : 2000;
    inputState.backwardsScanInterval = setInterval(() => {
        if (inputState.spacePressed) {
            moveScan(-1);
        } else {
            clearInterval(inputState.backwardsScanInterval);
            inputState.backwardsScanInterval = null;
        }
    }, speed);
}

// Input Listener
window.addEventListener('keydown', (e) => {
    if(window.classicChoiceDown?.(e))return;
    if(e.code==='NumpadEnter')e={code:'Enter',repeat:e.repeat,preventDefault:()=>{}};
    if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
    }
    if (e.repeat) return;

    if (e.code === 'Space' && !inputState.spacePressed && !inputState.spaceHoldTimeout && !inputState.backwardsScanInterval) {
        inputState.spacePressed = true;
        inputState.spaceHoldStartTime = Date.now();
        inputState.spaceLongTriggered = false;
        inputState.spaceHoldTimeout = setTimeout(() => {
            inputState.spaceLongTriggered = true;
            onSpaceLongPress();
            inputState.spaceHoldTimeout = null;
        }, inputState.config.longPress);
    }
    if (e.code === 'Enter' && !inputState.enterPressed) {
        inputState.enterPressed = true;
    }
});

window.addEventListener('keyup', (e) => {
    if(window.classicChoiceUp?.(e))return;
    if(e.code==='NumpadEnter')e={code:'Enter',repeat:e.repeat,preventDefault:()=>{}};
    if (e.code === 'Space' && inputState.spacePressed) {
        e.preventDefault();
        inputState.spacePressed = false;

        // Clear backwards scanning
        if (inputState.spaceHoldTimeout) {
            clearTimeout(inputState.spaceHoldTimeout);
            inputState.spaceHoldTimeout = null;
        }
        if (inputState.backwardsScanInterval) {
            clearInterval(inputState.backwardsScanInterval);
            inputState.backwardsScanInterval = null;
        }

        // Only forward scan if long press didn't trigger
        if (!inputState.spaceLongTriggered) {
            onSpaceShortPress();
        }
        inputState.spaceLongTriggered = false;
        inputState.spaceHoldStartTime = 0;
    }
    if (e.code === 'Enter' && inputState.enterPressed) {
        e.preventDefault();
        inputState.enterPressed = false;
        activateFocused();
    }
    if (e.code === 'Escape') {
        if(appState.state === 'GAME') setAppState('MENU');
    }
});

// Listen for cancelled inputs from scan-manager (e.g., too-short presses blocked by anti-tremor)
document.addEventListener('narbe-input-cancelled', (e) => {
    if (e.detail && (e.detail.key === ' ' || e.detail.code === 'Space')) {
        const wasBackScanning = !!inputState.backwardsScanInterval;
        inputState.spacePressed = false;
        inputState.spaceHoldStartTime = 0;
        if (inputState.spaceHoldTimeout) {
            clearTimeout(inputState.spaceHoldTimeout);
            inputState.spaceHoldTimeout = null;
        }
        if (inputState.backwardsScanInterval) {
            clearInterval(inputState.backwardsScanInterval);
            inputState.backwardsScanInterval = null;
        }
        // If cancelled due to 'too-short', still perform short press action - user intended to press

    }
    if (e.detail && (e.detail.key === 'Enter' || e.detail.code === 'Enter' || e.detail.code === 'NumpadEnter')) {
        inputState.enterPressed = false;
        // Perform select for short Enter presses

    }
});

// Initialize

// --- Global Mouse Support (Event Delegation) ---
// Handle clicks on any actionable item
document.body.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');

    if (target) {
        // Determine if this element is currently interactable based on state
        // (Optional: filter based on visibility if needed, but usually hidden elements can't be clicked)

        e.stopPropagation();
        handleMenuAction(target.dataset.action);
    }
});

// Handle hover for flexible input (Mouse + Keyboard/Switch)
document.body.addEventListener('mousemove', (e) => {
     // Use mousemove/mouseover to update scan index when hovering items
     // We use closest to find the container
     const target = e.target.closest('[data-scan="true"], .menu-item, .start-btn');
     if (target) {
         const focusables = getFocusables();
         const idx = focusables.indexOf(target);
         if (idx >= 0 && idx !== appState.scanIndex) {
             window.classicChoice?.align(target);
             refreshScanFocus(false); // Update visual but don't announce constantly
         }
     }
});

// Shared policy owns stationary choices; physics rolls and CPU turns remain native.
(function(){
 const rawFocus=refreshScanFocus,rawActivate=activateFocused,rawSpeak=speak;let adapter,syncing=false,heldSpace=false,heldEnter=false,braking=false,cancelSpace=false,lastAuto=NarbeScanManager.getSettings().autoScan;
 const status=document.createElement('div');status.id='classic-scan-status';status.hidden=true;status.style.cssText='width:100%;flex-shrink:0;grid-column:1/-1';const style=document.createElement('style');style.textContent='#classic-scan-status[hidden]{display:none!important}[data-narbe-scan-paused]{outline-style:dotted!important}';document.head.append(style);
 function describe(){const els=getFocusables().filter(el=>!el.disabled);if(!els.length)return null;let parent=appState.state==='GAME'?document.getElementById('ui-container'):appState.state==='FAHTZEE_SCORE'?document.querySelector('#fahtzee-scorecard-overlay > div'):els[0].closest('.menu-panel,.rules-panel');if(!parent)return null;const key=appState.state+(appState.state==='GAME'||appState.state==='RULES'?':'+appState.gameMode:'')+(appState.state==='GAME'?':'+(window.yarkleState?.currentPlayer??0)+':'+(window.fahtzeeState?.currentPlayer??0):'');if(status.parentElement!==parent)parent.prepend(status);return{key,statusHost:status,items:els.map((element,nativeIndex)=>({id:element.id||element.dataset.action||element.getAttribute('onclick')||key+':'+nativeIndex,label:()=>element.textContent.trim()||element.getAttribute('aria-label')||'Die',element,nativeIndex:getFocusables().indexOf(element)}))}}
 function sync(){if(syncing)return;syncing=true;try{const d=describe();adapter.setInputHeld(heldEnter||heldSpace&&!braking);adapter.sync(d);if(!d){status.hidden=true;appState.scanIndex=-1;rawFocus(false)}}finally{syncing=false}}
 adapter=NarbeChoiceScanAdapter.create({holdThreshold:inputState.config.longPress,stateHost:document.body,speak:rawSpeak,onHighlight(item,s){appState.scanIndex=item?.nativeIndex??-1;rawFocus(false);status.hidden=!(s.parked);if(s.index<0&&document.activeElement?.matches('button,.menu-item'))document.activeElement.blur()},onSelect(){rawActivate();sync()}});
 refreshScanFocus=()=>sync();moveScan=dir=>{sync();adapter.step(dir)};activateFocused=()=>{sync();adapter.select()};startAutoScan=stopAutoScan=function(){clearInterval(autoScanTimer);autoScanTimer=null;sync()};speak=function(text,interrupt=true){sync();return adapter.active?adapter.announce(text):rawSpeak(text,interrupt)};
 for(const name of ['setAppState','handleMenuAction','updateSettingsDisplay','updateSettingsUI','updateUI','renderYarkleDice','renderFahtzeeDice','showFahtzeeScorecard']){const native=eval(name);if(typeof native==='function'){const wrapped=function(...args){const r=native.apply(this,args);sync();return r};switch(name){case 'setAppState':setAppState=wrapped;window.setAppState=wrapped;break;case 'handleMenuAction':handleMenuAction=wrapped;break;case 'updateSettingsDisplay':updateSettingsDisplay=wrapped;break;case 'updateSettingsUI':updateSettingsUI=wrapped;break;case 'updateUI':updateUI=wrapped;break;case 'renderYarkleDice':renderYarkleDice=wrapped;break;case 'renderFahtzeeDice':renderFahtzeeDice=wrapped;break;case 'showFahtzeeScorecard':showFahtzeeScorecard=wrapped;break;case 'closeFahtzeeScorecard':closeFahtzeeScorecard=wrapped;break}}}
 window.classicChoiceDown=e=>{if(!['Space','Enter','NumpadEnter'].includes(e.code))return false;if(e.repeat)return true;sync();if(e.code==='Space'){heldSpace=true;braking=!!adapter.brakePress();if(braking){e.preventDefault();adapter.setInputHeld(heldEnter);return true}}else heldEnter=true;adapter.setInputHeld(heldEnter||heldSpace);return false};
 window.classicChoiceUp=e=>{if(!['Space','Enter','NumpadEnter'].includes(e.code))return false;if(e.code==='Space'){heldSpace=false;if(braking||cancelSpace){if(braking)adapter.brakeRelease();braking=cancelSpace=false;inputState.spacePressed=false;clearTimeout(inputState.spaceHoldTimeout);clearInterval(inputState.backwardsScanInterval);inputState.spaceHoldTimeout=inputState.backwardsScanInterval=null;adapter.setInputHeld(heldEnter);return true}}else heldEnter=false;adapter.setInputHeld(heldEnter||heldSpace);return false};
 function cancel(){heldSpace=heldEnter=braking=cancelSpace=false;inputState.spacePressed=inputState.enterPressed=inputState.spaceLongTriggered=false;clearTimeout(inputState.spaceHoldTimeout);clearInterval(inputState.backwardsScanInterval);inputState.spaceHoldTimeout=inputState.backwardsScanInterval=null;adapter.cancelInput()}
 NarbeScanManager.subscribe(next=>{if(next.autoScan!==lastAuto&&heldSpace&&!braking){cancelSpace=true;clearTimeout(inputState.spaceHoldTimeout);clearInterval(inputState.backwardsScanInterval);inputState.spaceHoldTimeout=inputState.backwardsScanInterval=null}lastAuto=next.autoScan;sync()});window.addEventListener('blur',cancel);document.addEventListener('narbe-input-cancelled',cancel);
 document.body.addEventListener('click',e=>{const el=e.target.closest('[data-action],[data-scan=true]');if(!el)return;sync();const item=adapter.context?.items.find(x=>x.element===el);if(item)adapter.align(item.id);queueMicrotask(sync)},true);
 window.classicChoice={getState:()=>adapter.getState(),getItems:()=>adapter.context?.items.map(x=>({id:x.id,label:typeof x.label==='function'?x.label():x.label}))||[],sync,align(element){sync();const item=adapter.context?.items.find(x=>x.element===element);if(item)adapter.align(item.id)}};
})();

updateUI();
setAppState('MENU');
refreshScanFocus();

// ============================================
// INITIATIVE SYSTEM (WHO GOES FIRST)
// ============================================
function runInitiativeRoll(callback) {
    try {
    appState.players = parseInt(appState.players) || 1;
    console.log('[INITIATIVE] runInitiativeRoll called, players:', appState.players);
    // Lock controls during initiative
    appState.initiativePhase = true;
    refreshScanFocus(); // Clear any focused elements

    clearSceneDice();
    const instructionsEl = document.getElementById('instructions');
    instructionsEl.innerHTML = "Rolling for initiative...<br><span style='font-size:16px'>Players: " + appState.players + "</span>";
    instructionsEl.style.display = 'block'; // Make sure it's visible
    instructionsEl.style.color = '#ffeb3b'; // Yellow for visibility
    instructionsEl.style.fontSize = '24px';

    camera.position.set(0, 18, 1);
    camera.lookAt(0,0,0);

    // Dice Data Setup
    let diceData = [];
    const isSinglePlayer = (appState.players === 1);

    console.log('[INITIATIVE] isSinglePlayer:', isSinglePlayer);

    if (isSinglePlayer) {
        // Player vs CPU
        diceData = [
            { id: 'player', color: '#2e7d32', label: 'You' }, // Player 1 (Green)
            { id: 'cpu', color: '#c62828', label: 'CPU' }     // CPU (Red)
        ];
        speak("Let's see who goes first! Rolling off.");
    } else {
        // Multiplayer (2-4 Players)
        // P1: Red, P2: Blue, P3: Green, P4: Yellow
        const colors = ['#ff0000', '#0000ff', '#00ff00', '#ffff00'];
        const labels = ['Player 1', 'Player 2', 'Player 3', 'Player 4'];

        for(let i=0; i<appState.players; i++) {
            diceData.push({ id: `p${i+1}`, idx: i, color: colors[i], label: labels[i] });
        }
        speak("Rolling initiative for " + appState.players + " players.");
    }

    diceObjects = []; // Reset global tracker

    console.log('[INITIATIVE] Creating', diceData.length, 'dice');

    diceData.forEach((d, i) => {
        // Custom colored dice
        const geometry = new THREE.BoxGeometry(1.2, 1.2, 1.2);
        const shape = new CANNON.Box(new CANNON.Vec3(0.6, 0.6, 0.6));
        const order = [1, 6, 2, 5, 3, 4];
        const matArray = order.map(n => new THREE.MeshStandardMaterial({ 
            map: createTexture('dot', n, d.color), roughness: 0.2
        }));

        const mesh = new THREE.Mesh(geometry, matArray);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.userData = { type: 'die', body: shape, diceType: 'd6', label: d.label, id: d.id, ownerIdx: d.idx };

        const body = new CANNON.Body({ mass: 5, shape: shape, material: diceMaterial });

        // Position dice nicely
         const spread = 2.5;
        const startX = -((diceData.length - 1) * spread) / 2;
        const x = startX + (i * spread);

        body.position.set(x, 10, 0);
        body.angularVelocity.set(Math.random()*20, Math.random()*20, Math.random()*20);

        scene.add(mesh);
        world.addBody(body);
        diceObjects.push({ mesh, body }); // Use standard array so physics updates them

        setTimeout(() => SoundFX.play('roll'), i * 300);
    });

    // Wait and read
    setTimeout(() => {
        // Collect results
        let rollResults = [];
        try {
            rollResults = diceObjects.filter(o=>o&&o.mesh).map(obj => {
                let val = 1;
                try { val = readDieValue(obj); } catch(e){ val = Math.floor(Math.random()*6)+1; }
                const u = obj.mesh.userData || {};
                // Ensure idx is valid for multiplayer
                let idx = u.ownerIdx;
                if (idx === undefined && u.id && typeof u.id === 'string' && u.id.startsWith('p')) {
                     idx = parseInt(u.id.substring(1)) - 1;
                }
                return { val: val, id: u.id, label: u.label, idx: idx };
            });
        } catch(e){}

        if(rollResults.length === 0) {
            setTimeout(() => runInitiativeRoll(callback), 1000);
            return;
        }

        // Announce
        const resultText = rollResults.map(r => `${r.label} rolled ${r.val}`).join(", ");
        speak(resultText);

        // Determine Winner
        rollResults.sort((a,b) => b.val - a.val); // Descending

        const winner = rollResults[0];
        const tie = (rollResults.length > 1 && rollResults[0].val === rollResults[1].val);

        if (tie) {
            speak("It's a tie for first! Reroll.");
            setTimeout(() => runInitiativeRoll(callback), 3000);
        } else {
            speak(`${winner.label} goes first!`);
            document.getElementById('instructions').textContent = `${winner.label} starts!`;

            setTimeout(() => {
                appState.initiativePhase = false;
                document.getElementById('instructions').textContent = ''; 

                if (isSinglePlayer) {
                     // Original Callback Signature: true/false for Player/CPU
                    callback(winner.id === 'player');
                } else {
                    // New Multiplayer Signature: index of starting player
                    callback(winner.idx);
                }
                refreshScanFocus();
            }, 2000);
        }
    }, 4000);
    } catch (err) {
        console.error('[INITIATIVE] Critical Error:', err);
        alert("Initiative Error: " + err.message);
        appState.initiativePhase = false;
        callback(0);
    }
}

// ============================================
// FARKLE GAME ENGINE
// ============================================
const yarkleState = {
    dice: [0, 0, 0, 0, 0, 0], // 6 dice values (1-6)
    held: [false, false, false, false, false, false], // Which dice are held/scored
    locked: [false, false, false, false, false, false], // Locked after scoring
    turnScore: 0,
    totalScore: 0,
    aiScore: 0,
    isPlayerTurn: true,
    rollCount: 0,
    hasRolled: false,
    targetScore: 10000,
    currentPlayer: 0, // 0-indexed current player
    scores: [0, 0, 0, 0], // Multiplayer scores
    isBanking: false, // Lock to prevent multiple bank operations
    turnId: 0 // Unique turn ID to prevent cross-turn banking
};
window.yarkleState = yarkleState; // Expose for getFocusables

const YARKLE_SCORING = {
    // Single dice
    1: 100,
    5: 50,
    // Three of a kind
    '111': 1000, '222': 200, '333': 300, '444': 400, '555': 500, '666': 600,
    // Four/Five/Six of a kind (doubling rule)
    '1111': 2000, '2222': 400, '3333': 600, '4444': 800, '5555': 1000, '6666': 1200,
    '11111': 4000, '22222': 800, '33333': 1200, '44444': 1600, '55555': 2000, '66666': 2400,
    '111111': 8000, '222222': 1600, '333333': 2400, '444444': 3200, '555555': 4000, '666666': 4800,
    // Special
    'threePairs': 1500,
    'straight': 2500
};

function calculateYarkleScore(diceValues) {
    // Count occurrences
    const counts = [0, 0, 0, 0, 0, 0, 0]; // index 1-6
    diceValues.forEach(v => counts[v]++);

    let score = 0;
    const usedDice = []; // Tracks VALUES used, not indices

    // Check for straight (1-2-3-4-5-6)
    if (diceValues.length === 6 && counts[1] === 1 && counts[2] === 1 && counts[3] === 1 && counts[4] === 1 && counts[5] === 1 && counts[6] === 1) {
        return { score: 2500, allScoring: true, usedDice: [1,2,3,4,5,6] };
    }

    // Check for three pairs
    let pairCount = 0;
    for (let i = 1; i <= 6; i++) {
        if (counts[i] === 2) pairCount++;
    }
    if (diceValues.length === 6 && pairCount === 3) {
        return { score: 1500, allScoring: true, usedDice: diceValues };
    }

    // Check for sets of 3 or more
    for (let face = 1; face <= 6; face++) {
        if (counts[face] >= 3) {
            const key = String(face).repeat(counts[face]);
            if (YARKLE_SCORING[key]) {
                score += YARKLE_SCORING[key];
                for (let i = 0; i < counts[face]; i++) usedDice.push(face);
                counts[face] = 0;
            } else if (counts[face] >= 3) {
                // Fallback: three of a kind base
                const baseKey = String(face).repeat(3);
                score += YARKLE_SCORING[baseKey] || (face === 1 ? 1000 : face * 100);
                for (let i = 0; i < 3; i++) usedDice.push(face);
                counts[face] -= 3;
            }
        }
    }

    // Remaining 1s and 5s
    if (counts[1] > 0) {
        score += counts[1] * 100;
        for (let i = 0; i < counts[1]; i++) usedDice.push(1);
    }
    if (counts[5] > 0) {
         score += counts[5] * 50;
         for (let i = 0; i < counts[5]; i++) usedDice.push(5);
    }

    return { score, usedDice, allScoring: usedDice.length === diceValues.length };
}

// Dice face rendering with dots
function createDiceFaceHTML(value) {
    const dotPositions = {
        1: [[50, 50]],
        2: [[25, 25], [75, 75]],
        3: [[25, 25], [50, 50], [75, 75]],
        4: [[25, 25], [75, 25], [25, 75], [75, 75]],
        5: [[25, 25], [75, 25], [50, 50], [25, 75], [75, 75]],
        6: [[25, 25], [75, 25], [25, 50], [75, 50], [25, 75], [75, 75]]
    };

    if (!value || value < 1 || value > 6) return '?';

    const dots = dotPositions[value];
    let html = '';
    dots.forEach(([x, y]) => {
        html += `<div style="position:absolute; width:12px; height:12px; background:#222; border-radius:50%; left:${x}%; top:${y}%; transform:translate(-50%,-50%);"></div>`;
    });
    return html;
}

function renderYarkleDice() {
    console.log('[YARKLE] renderYarkleDice called, players:', appState.players, 'currentPlayer:', yarkleState.currentPlayer);
    // NOTE: DOM Elements for dice row were removed in favor of 3D overlay interaction.
    // This function now primarily updates the text scores.
    // But we keep the logic clean to avoid crashes if someone tries to reference removed elements.

    const row = document.getElementById('yarkle-dice-row');
    if(row) {
        row.innerHTML = '';
        // (Old DOM rendering logic skipped since element is removed from HTML)
    }

    // Update info
    document.getElementById('yarkle-turn-score').textContent = yarkleState.turnScore;

    // Player score colors: Red, Blue, Green, Yellow
    const mpColors = ['#ff0000', '#0055ff', '#00aa00', '#eebd00'];

    if (appState.players === 1) {
        // 1P Mode Labels (YOU vs CPU)
        document.getElementById('yarkle-score-p1').style.display = '';
        document.getElementById('yarkle-score-cpu').style.display = '';
        document.getElementById('yarkle-mp-scoreboard').style.display = 'none';

        document.getElementById('yarkle-total-score').textContent = yarkleState.totalScore;
        document.getElementById('yarkle-ai-score').textContent = yarkleState.aiScore;
        document.getElementById('yarkle-turn-indicator').textContent = yarkleState.isPlayerTurn ? 'Your Turn' : "CPU's Turn";
        document.getElementById('yarkle-turn-indicator').style.color = '';
    } else {
        // Multiplayer - Hide 1P elements, show scoreboard
        document.getElementById('yarkle-score-p1').style.display = 'none';
        document.getElementById('yarkle-score-cpu').style.display = 'none';

        const scoreboard = document.getElementById('yarkle-mp-scoreboard');
        scoreboard.style.display = 'flex';
        scoreboard.innerHTML = '';

        for (let i = 0; i < appState.players; i++) {
            const isCurrentPlayer = (i === yarkleState.currentPlayer);
            const span = document.createElement('span');
            span.style.background = mpColors[i];
            span.style.padding = '3px 10px';
            span.style.borderRadius = '5px';
            span.style.border = isCurrentPlayer ? '2px solid #fff' : '2px solid transparent';
            span.style.fontWeight = isCurrentPlayer ? 'bold' : 'normal';
            span.innerHTML = `P${i+1}: <strong>${yarkleState.scores[i]}</strong>`;
            scoreboard.appendChild(span);
        }

        const pColor = mpColors[yarkleState.currentPlayer];
        const ind = document.getElementById('yarkle-turn-indicator');
        if(ind) {
            ind.textContent = `Player ${yarkleState.currentPlayer + 1}'s Turn`;
            ind.style.color = pColor;
        }
    }

    // Update Overlays (since dice state changed)
    updateDiceOverlays();
}

function toggleYarkleHold(index) {
    if (yarkleState.locked[index]) return;
    if (!yarkleState.hasRolled) {
        // Can't select dice before rolling
        document.getElementById('yarkle-message').textContent = 'Roll the dice first!';
        speak('Roll the dice first!');
        return;
    }
    yarkleState.held[index] = !yarkleState.held[index];
    SoundFX.play('select');

    const v = yarkleState.dice[index];
    if (yarkleState.held[index]) {
        speak(`Holding ${v}`);
    }

    renderYarkleDice();
    updateYarklePreview();
    updateDiceGlows();
}

function updateYarklePreview(shouldSpeak = true) {
    const heldValues = yarkleState.dice.filter((v, i) => yarkleState.held[i] && !yarkleState.locked[i]);
    const result = calculateYarkleScore(heldValues);
    const msg = document.getElementById('yarkle-message');
    const turnScoreEl = document.getElementById('yarkle-turn-score');

    const totalPotential = yarkleState.turnScore + result.score;

    if (turnScoreEl) {
        turnScoreEl.textContent = totalPotential;
    }

    if (heldValues.length > 0) {
        msg.textContent = `Selected: ${result.score} (Total: ${totalPotential})`;
        if (shouldSpeak) {
             speak(`${result.score} selected. Total: ${totalPotential}`, false); 
        }
    } else {
        msg.textContent = `Turn Score: ${yarkleState.turnScore}`;
    }
}

function yarkleRoll() {
    // Prevent rolling during banking or when it's not player's turn
    if (yarkleState.isBanking) return;
    if (appState.players === 1 && !yarkleState.isPlayerTurn) return;
    
    const msg = document.getElementById('yarkle-message');

    // Lock held dice and add their score
    const heldValues = yarkleState.dice.filter((v, i) => yarkleState.held[i] && !yarkleState.locked[i]);
    if (yarkleState.hasRolled && heldValues.length === 0) {
        msg.textContent = 'You must set aside at least one scoring die!';
        return;
    }

    if (yarkleState.hasRolled && heldValues.length > 0) {
        const result = calculateYarkleScore(heldValues);

        // Rule Enforcement: Cannot hold non-scoring dice
        // Verify that ALL held dice are actually used in the scoring combination
        // result.usedDice contains the VALUES used. We must check counts.
        const usedCounts = [0,0,0,0,0,0,0];
        result.usedDice.forEach(v => usedCounts[v]++);

        const heldCounts = [0,0,0,0,0,0,0];
        heldValues.forEach(v => heldCounts[v]++);

        let invalidHold = false;
        for(let v=1; v<=6; v++) {
            if (heldCounts[v] > usedCounts[v]) {
                invalidHold = true;
                break;
            }
        }

        if (result.score === 0 || invalidHold) {
             msg.textContent = 'You can only hold dice that score points!';
             speak('You can only hold dice that score points! Uncheck non-scoring dice.');
             return;
        }

        yarkleState.turnScore += result.score;

        // Lock the held dice
        for (let i = 0; i < 6; i++) {
            if (yarkleState.held[i]) yarkleState.locked[i] = true;
        }
    }

    // Check for hot dice (all 6 locked)
    const allLocked = yarkleState.locked.every(l => l);
    if (allLocked) {
        // Hot dice! Reset all locks
        yarkleState.locked = [false, false, false, false, false, false];
        yarkleState.held = [false, false, false, false, false, false];
        msg.textContent = 'HOT DICE! Roll all 6 again!';
    }

    // Disable buttons during roll
    document.getElementById('yarkleRollBtn').disabled = true;
    document.getElementById('yarkleBankBtn').disabled = true;
    appState.isRolling = true;
    refreshScanFocus();

    // Get locked indices data (skip these)
    const lockedData = [];
    for (let i = 0; i < 6; i++) {
        if (yarkleState.locked[i]) lockedData.push({ index: i, value: yarkleState.dice[i] });
    }

    msg.textContent = 'Rolling...';
    speak('Rolling!');
    SoundFX.play('roll');

    // Roll 3D dice and get results
    throw3DDice(6, lockedData, (results) => {
        appState.isRolling = false;
        // Apply results to unlocked dice
        for (let i = 0; i < 6; i++) {
            if (!yarkleState.locked[i]) {
                yarkleState.dice[i] = results[i] || Math.floor(Math.random() * 6) + 1;
                yarkleState.held[i] = false;
            }
        }
        yarkleState.rollCount++;
        yarkleState.hasRolled = true;

        // Re-enable buttons
        document.getElementById('yarkleRollBtn').disabled = false;
        document.getElementById('yarkleBankBtn').disabled = false;

        // Check for yarkle
        const unlockedValues = yarkleState.dice.filter((v, i) => !yarkleState.locked[i]);
        const yarkleCheck = calculateYarkleScore(unlockedValues);
        if (yarkleCheck.score === 0) {
            msg.textContent = 'BUST! You lose all turn points!';
            speak('Bust! You lose all turn points!');
            showPopupText('BUST!', 'bust');
            SoundFX.play('bust');
            yarkleState.turnScore = 0;
            setTimeout(() => yarkleEndTurn(true), 5000);
        } else {
            // Announce what they rolled
            const diceStr = unlockedValues.join(', ');
            msg.textContent = 'Select ROLL or BANK';
            
            // Calculate POTENTIAL total if they take all available points
            // This is just for announcement context.
            // The user asked for "Turn points added up".
            
            const potentialTotal = yarkleState.turnScore + yarkleCheck.score;
            speak(`${yarkleCheck.score} points available. Potential Total: ${potentialTotal}.`);

            // Reset scan index to start at first die
            appState.scanIndex = 0;

            // Feature: Auto-Highlight Max Points
            // Logic: Find the best scoring strategy using ALL unlocked dice
            // We assume the user wants to score the MAX possible points from this roll.
            // Scoring logic is complex because multiple combinations might exist.
            // Simple heuristic: Count occurrences, prioritize large combos, then singles.

            const counts = [0, 0, 0, 0, 0, 0, 0];
            yarkleState.dice.forEach((v, i) => {
                if (!yarkleState.locked[i]) counts[v]++;
            });

            const toHold = new Set(); // Indices to hold

            // 1. Check for Straight (1-6)
            const isStraight = (unlockedValues.length === 6 && counts[1]===1 && counts[2]===1 && counts[3]===1 && counts[4]===1 && counts[5]===1 && counts[6]===1);
            if (isStraight) {
                 // Hold everything
                 for(let i=0; i<6; i++) if(!yarkleState.locked[i]) toHold.add(i);
            } else {
                 // 2. Check for Three Pairs
                 // Check for pairs...
                 let pairs = 0;
                 for(let v=1; v<=6; v++) if(counts[v] === 2) pairs++;
                 if(unlockedValues.length === 6 && pairs === 3) {
                     // Hold everything
                     for(let i=0; i<6; i++) if(!yarkleState.locked[i]) toHold.add(i);
                 } else {
                     // 3. Standard Combos
                     // Prioritize trips/quads
                     for(let v=1; v<=6; v++) {
                         if(counts[v] >= 3) {
                             // Find indices for this value and add them
                             let needed = counts[v];
                             for(let i=0; i<6; i++) {
                                 if(!yarkleState.locked[i] && yarkleState.dice[i] === v && needed > 0) {
                                     toHold.add(i);
                                     needed--;
                                 }
                             }
                         }
                     }
                     // 4. Single 1s and 5s
                     // Only add if not part of a bigger combo (already handled by counts[v] check above since we only looked for >=3)
                     // Actually, if we had 4 ones, the loop above took all 4. 
                     // If we had 1 or 2 ones, loop skipped. We take them now.
                     [1, 5].forEach(v => {
                         if (counts[v] < 3) {
                             for(let i=0; i<6; i++) {
                                 if(!yarkleState.locked[i] && yarkleState.dice[i] === v) {
                                     toHold.add(i);
                                 }
                             }
                         }
                     });
                 }
            }

            // Apply Holds
            toHold.forEach(idx => {
                yarkleState.held[idx] = true;
            });

            // Render updated dice state first (updates 3D models and DOM)
            // Note: renderYarkleDice resets turn score display to base score, 
            // so we must call updateYarklePreview AFTER it to show potential score.
            renderYarkleDice();

            // Force immediate UI update of Turn Score
            updateYarklePreview(false); 

            // Highlight scoring dice (visual update)
            highlightScoringYarkleDice();
        }
    }); // End throw3DDice callback
}

// Highlight dice that are scoring
function highlightScoringYarkleDice() {
    // Note: DOM-based highlights replaced by updateDiceOverlays() in game loop.
    // This function is kept to avoid runtime errors if still called,
    // but the visual logic is now handled in updateDiceOverlays.
}

function yarkleBank() {
    // Comprehensive guards to prevent multi-banking and cross-turn exploits
    if (!yarkleState.hasRolled) return;
    if (yarkleState.isBanking) return; // Already banking - prevent spam
    if (yarkleState.turnScore === 0 && yarkleState.dice.every(d => d === 0)) return; // No points to bank
    
    // In single player mode, verify it's actually player's turn
    if (appState.players === 1 && !yarkleState.isPlayerTurn) return;
    
    // Lock banking immediately to prevent double-banking
    yarkleState.isBanking = true;
    const bankingTurnId = yarkleState.turnId; // Capture current turn ID

    // Add any currently held dice
    const heldValues = yarkleState.dice.filter((v, i) => yarkleState.held[i] && !yarkleState.locked[i]);
    const result = calculateYarkleScore(heldValues);
    yarkleState.turnScore += result.score;
    
    // Double-check turn didn't change during calculation
    if (bankingTurnId !== yarkleState.turnId) {
        yarkleState.isBanking = false;
        return;
    }

    // Update score for current player
    if (appState.players === 1) {
         yarkleState.totalScore += yarkleState.turnScore;
    } else {
         yarkleState.scores[yarkleState.currentPlayer] += yarkleState.turnScore;
    }

    const currentTotal = (appState.players === 1) ? yarkleState.totalScore : yarkleState.scores[yarkleState.currentPlayer];
    const pLabel = (appState.players === 1) ? "You" : `Player ${yarkleState.currentPlayer+1}`;

    const msg = document.getElementById('yarkle-message');
    msg.textContent = `Banked ${yarkleState.turnScore}! ${pLabel} Total: ${currentTotal}`;
    speak(`Banked ${yarkleState.turnScore}!`);
    showPopupText(`+${yarkleState.turnScore}`, 'bank');
    SoundFX.play('bank');

    // Update UI immediately to show new total
    renderYarkleDice();

    if (currentTotal >= yarkleState.targetScore) {
        SoundFX.play('win');
        const winText = (pLabel === 'You') ? 'You Win' : `${pLabel} Wins`;
        showPopupText(winText.toUpperCase(), 'win');
        speak(`${winText}!`);
        msg.textContent = `${winText.toUpperCase()}! Final score: ${currentTotal}`;
        setTimeout(() => {
            setAppState('MENU');
        }, 5000);
    } else {
        setTimeout(() => yarkleEndTurn(false), 3500);
    }
}

function yarkleEndTurn(wasYarkle) {
    resetTableColor();
    yarkleState.dice = [0, 0, 0, 0, 0, 0];
    yarkleState.held = [false, false, false, false, false, false];
    yarkleState.locked = [false, false, false, false, false, false];
    yarkleState.turnScore = 0;
    yarkleState.rollCount = 0;
    yarkleState.hasRolled = false;
    yarkleState.isBanking = false; // Reset banking lock
    yarkleState.turnId++; // Increment turn ID to invalidate any pending bank operations

    if (appState.players === 1) {
        // Single Player (Player vs CPU) Logic
        if (yarkleState.isPlayerTurn) {
            yarkleState.isPlayerTurn = false;
            renderYarkleDice();
            document.getElementById('yarkle-message').textContent = "CPU is thinking...";
            speak(`CPU's turn. CPU has ${yarkleState.aiScore} points.`);
            setTimeout(yarkleAITurn, 1000);
        } else {
            yarkleState.isPlayerTurn = true;
            appState.scanIndex = 0;
            renderYarkleDice();
            document.getElementById('yarkle-message').textContent = 'Your turn - click ROLL';
            speak(`Your turn! You have ${yarkleState.totalScore} points.`);
            setTimeout(() => refreshScanFocus(false), 100);
        }
    } else {
        // Multiplayer Turn Switch
        yarkleState.currentPlayer = (yarkleState.currentPlayer + 1) % appState.players;
        appState.scanIndex = 0; // Reset scan to start

        renderYarkleDice();

        const pNum = yarkleState.currentPlayer + 1;
        document.getElementById('yarkle-message').textContent = `Player ${pNum}'s Turn`;
        speak(`Player ${pNum}'s turn! You have ${yarkleState.scores[yarkleState.currentPlayer]} points.`);
        setTimeout(() => refreshScanFocus(false), 100);
    }
}

// Yarkle AI logic
function yarkleAITurn() {
    if (appState.state !== 'GAME') return; // STOP if menu opened
    resetTableColor();

    const msg = document.getElementById('yarkle-message');
    msg.textContent = 'CPU rolling...';
    SoundFX.play('roll');

    // Get locked indices
    const lockedData = [];
    for (let i = 0; i < 6; i++) {
        if (yarkleState.locked[i]) lockedData.push({ index: i, value: yarkleState.dice[i] });
    }

    // Roll 3D dice for AI
    throw3DDice(6, lockedData, (results) => {
        for (let i = 0; i < 6; i++) {
            if (!yarkleState.locked[i]) {
                yarkleState.dice[i] = results[i] || Math.floor(Math.random() * 6) + 1;
                yarkleState.held[i] = false;
            }
        }
        renderYarkleDice();

        // Check for yarkle
        const unlockedValues = yarkleState.dice.filter((v, i) => !yarkleState.locked[i]);
        const yarkleCheck = calculateYarkleScore(unlockedValues);

        if (yarkleCheck.score === 0) {
            msg.textContent = 'CPU BUSTED!';
            speak('CPU busted!');
            showPopupText('BUST!', 'bust');
            SoundFX.play('bust');
            yarkleState.turnScore = 0;
            setTimeout(() => yarkleEndTurn(true), 3000);
            return;
        }

        // AI Strategy: Set aside all scoring dice
        const counts = [0, 0, 0, 0, 0, 0, 0];
        unlockedValues.forEach(v => counts[v]++);

        // Find scoring dice indices and hold them
        for (let i = 0; i < 6; i++) {
            if (yarkleState.locked[i]) continue;
            const v = yarkleState.dice[i];
            if (v === 1 || v === 5 || counts[v] >= 3) {
                yarkleState.held[i] = true;
            }
        }

        // Calculate score from held dice
        const heldValues = yarkleState.dice.filter((v, i) => yarkleState.held[i] && !yarkleState.locked[i]);
        const result = calculateYarkleScore(heldValues);
        yarkleState.turnScore += result.score;

        // Lock held dice
        for (let i = 0; i < 6; i++) {
            if (yarkleState.held[i]) yarkleState.locked[i] = true;
        }

        renderYarkleDice();
        msg.textContent = `CPU scored ${result.score} (Turn: ${yarkleState.turnScore})`;

        // Check for hot dice
        const allLocked = yarkleState.locked.every(l => l);
        if (allLocked) {
            yarkleState.locked = [false, false, false, false, false, false];
            yarkleState.held = [false, false, false, false, false, false];
            msg.textContent = 'CPU got HOT DICE! Rolling again...';
            setTimeout(yarkleAITurn, 1500);
            return;
        }

        // Decide: bank or roll again
        const unlockedCount = yarkleState.locked.filter(l => !l).length;
        const shouldBank = yarkleState.turnScore >= 300 && (unlockedCount <= 2 || yarkleState.turnScore >= 500);

        if (shouldBank || yarkleState.aiScore + yarkleState.turnScore >= yarkleState.targetScore) {
            setTimeout(() => {
                yarkleState.aiScore += yarkleState.turnScore;
                
                // Set Bank Color (Blue)
                if (window.floorMat) window.floorMat.color.setHex(0x002e8a);
                if (window.scene) window.scene.background = new THREE.Color(0x002e8a);

                msg.textContent = `CPU banked ${yarkleState.turnScore}! CPU Total: ${yarkleState.aiScore}`;
                speak(`CPU banked ${yarkleState.turnScore} points.`);
                showPopupText(`+${yarkleState.turnScore}`, 'bank');
                SoundFX.play('bank');

                if (yarkleState.aiScore >= yarkleState.targetScore) {
                    SoundFX.play('lose');
                    speak('CPU wins!');
                    showPopupText('CPU WINS', 'win');
                    msg.textContent = `CPU WINS! Final score: You: ${yarkleState.totalScore} vs CPU: ${yarkleState.aiScore}`;
                    setTimeout(() => {
                        setAppState('MENU');
                    }, 5000);
                } else {
                    setTimeout(() => yarkleEndTurn(false), 4500);
                }
            }, 1000);
        } else {
            setTimeout(yarkleAITurn, 1500);
        }
    });
}

function initYarkle() {
    console.log('[YARKLE] initYarkle called, players:', appState.players);
    yarkleState.dice = [0, 0, 0, 0, 0, 0];
    yarkleState.held = [false, false, false, false, false, false];
    yarkleState.locked = [false, false, false, false, false, false];
    yarkleState.turnScore = 0;

    // Multiplayer Setup
    yarkleState.scores = [0, 0, 0, 0]; // P1-P4 scores
    yarkleState.totalScore = 0; // Legacy P1 score
    yarkleState.aiScore = 0;    // Legacy CPU score
    yarkleState.currentPlayer = 0; // Initialize before initiative roll

    yarkleState.rollCount = 0;
    yarkleState.hasRolled = false;
    yarkleState.isBanking = false; // Reset banking lock
    yarkleState.turnId = 0; // Reset turn ID

    // --- RANDOM START (NO INITIATIVE ROLL) ---
    const isSinglePlayer = (appState.players === 1);
    let startVal;

    if (isSinglePlayer) {
        // 50/50 chance for single player vs CPU
        startVal = Math.random() < 0.5; // boolean: true=Player
        speak(startVal ? "You go first!" : "CPU goes first!");
    } else {
        // Random player index
        startVal = Math.floor(Math.random() * appState.players);
        speak(`Player ${startVal + 1} goes first!`);
    }

    // Small delay for speech, then start
    setTimeout(() => {
        console.log('[YARKLE] Starting game, startVal:', startVal);
        // Determine Starting Player
        if (appState.players === 1) {
            yarkleState.isPlayerTurn = startVal; // boolean in 1-player mode
            yarkleState.currentPlayer = 0; // 0=Player, 1=CPU (simulated)
        } else {
            yarkleState.currentPlayer = startVal; // index 0-3
            yarkleState.isPlayerTurn = true; // Always player turn in multiplayer
        }

        clearSceneDice();

        // Initialize UI text
        renderYarkleDice(); 

        if (appState.players === 1) {
             if (yarkleState.isPlayerTurn) {
                document.getElementById('yarkle-message').textContent = 'Your turn - click ROLL';
                speak('Your turn! You have 0 points.');
            } else {
                document.getElementById('yarkle-message').textContent = "CPU's turn...";
                speak("CPU's turn. CPU has 0 points.");
                setTimeout(yarkleAITurn, 1000);
            }
        } else {
            // Multiplayer Start
            const pNum = yarkleState.currentPlayer + 1;
            document.getElementById('yarkle-message').textContent = `Player ${pNum}'s Turn`;
            speak(`Player ${pNum}'s turn! You have 0 points.`);
            setTimeout(() => refreshScanFocus(false), 50);
        }
    }, 1500);
}

// Yarkle event listeners - MOVED TO INLINE ONCLICK HANDLERS
// document.getElementById('yarkleRollBtn').addEventListener('click', () => { ... });
// document.getElementById('yarkleBankBtn').addEventListener('click', () => { ... });
// document.getElementById('yarklePauseBtn').addEventListener('click', () => setAppState('PAUSE'));

// ============================================
// FAHTZEE GAME ENGINE  
// ============================================
const fahtzeeState = {
    dice: [0, 0, 0, 0, 0], // 5 dice
    held: [false, false, false, false, false],
    rollsLeft: 3,
    round: 1,
    totalScore: 0,
    aiScore: 0,
    isPlayerTurn: true,
    upperBonus: false,
    aiUpperBonus: false,
    currentPlayer: 0, // 0-indexed current player
    playerScores: [0, 0, 0, 0], // Multiplayer scores
    scorecard: {
        // Upper section
        ones: null, twos: null, threes: null, fours: null, fives: null, sixes: null,
        // Lower section
        threeOfAKind: null, fourOfAKind: null, fullHouse: null,
        smallStraight: null, largeStraight: null, fahtzee: null, chance: null
    },
    aiScorecard: {
        ones: null, twos: null, threes: null, fours: null, fives: null, sixes: null,
        threeOfAKind: null, fourOfAKind: null, fullHouse: null,
        smallStraight: null, largeStraight: null, fahtzee: null, chance: null
    },
    fahtzeeBonus: 0,
    aiFahtzeeBonus: 0,
    isScoring: false, // Lock to prevent multiple score operations
    hasRolledThisTurn: false // Track if player has rolled this turn
};
window.fahtzeeState = fahtzeeState; // Expose for getFocusables

const FAHTZEE_CATEGORIES = {
    ones: { name: 'Ones', section: 'upper', calc: (d) => d.filter(v => v === 1).reduce((a, b) => a + b, 0) },
    twos: { name: 'Twos', section: 'upper', calc: (d) => d.filter(v => v === 2).reduce((a, b) => a + b, 0) },
    threes: { name: 'Threes', section: 'upper', calc: (d) => d.filter(v => v === 3).reduce((a, b) => a + b, 0) },
    fours: { name: 'Fours', section: 'upper', calc: (d) => d.filter(v => v === 4).reduce((a, b) => a + b, 0) },
    fives: { name: 'Fives', section: 'upper', calc: (d) => d.filter(v => v === 5).reduce((a, b) => a + b, 0) },
    sixes: { name: 'Sixes', section: 'upper', calc: (d) => d.filter(v => v === 6).reduce((a, b) => a + b, 0) },
    threeOfAKind: { name: 'Three of a Kind', section: 'lower', calc: (d) => {
        const counts = [0,0,0,0,0,0,0];
        d.forEach(v => counts[v]++);
        return counts.some(c => c >= 3) ? d.reduce((a, b) => a + b, 0) : 0;
    }},
    fourOfAKind: { name: 'Four of a Kind', section: 'lower', calc: (d) => {
        const counts = [0,0,0,0,0,0,0];
        d.forEach(v => counts[v]++);
        return counts.some(c => c >= 4) ? d.reduce((a, b) => a + b, 0) : 0;
    }},
    fullHouse: { name: 'Full House', section: 'lower', calc: (d) => {
        const counts = [0,0,0,0,0,0,0];
        d.forEach(v => counts[v]++);
        const vals = counts.filter(c => c > 0);
        return (vals.includes(3) && vals.includes(2)) ? 25 : 0;
    }},
    smallStraight: { name: 'Small Straight', section: 'lower', calc: (d) => {
        const unique = [...new Set(d)].sort().join('');
        return (unique.includes('1234') || unique.includes('2345') || unique.includes('3456')) ? 30 : 0;
    }},
    largeStraight: { name: 'Large Straight', section: 'lower', calc: (d) => {
        const sorted = [...d].sort().join('');
        return (sorted === '12345' || sorted === '23456') ? 40 : 0;
    }},
    fahtzee: { name: 'FAHTZEE', section: 'lower', calc: (d) => {
        const counts = [0,0,0,0,0,0,0];
        d.forEach(v => counts[v]++);
        return counts.some(c => c >= 5) ? 50 : 0;
    }},
    chance: { name: 'Chance', section: 'lower', calc: (d) => d.reduce((a, b) => a + b, 0) }
};

function renderFahtzeeDice() {
    console.log('[FAHTZEE] renderFahtzeeDice called, players:', appState.players, 'currentPlayer:', fahtzeeState.currentPlayer);
     // NOTE: DOM Elements for dice row were removed in favor of 3D overlay interaction.
     const row = document.getElementById('fahtzee-dice-row');
     if (row) {
         row.innerHTML = '';
     }

    document.getElementById('fahtzee-round').textContent = fahtzeeState.round;
    document.getElementById('fahtzee-rolls-left').textContent = fahtzeeState.rollsLeft;

    // Player score colors: Red, Blue, Green, Yellow
    const mpColors = ['#ff0000', '#0055ff', '#00aa00', '#eebd00'];

    if (appState.players === 1) {
        // 1P Mode Labels (YOU vs CPU)
        document.getElementById('fahtzee-score-p1').style.display = '';
        document.getElementById('fahtzee-score-cpu').style.display = '';
        document.getElementById('fahtzee-mp-scoreboard').style.display = 'none';

        document.getElementById('fahtzee-total-score').textContent = fahtzeeState.totalScore;
        document.getElementById('fahtzee-ai-score').textContent = fahtzeeState.aiScore;
        document.getElementById('fahtzee-turn-indicator').textContent = fahtzeeState.isPlayerTurn ? 'Your Turn' : "CPU's Turn";
        document.getElementById('fahtzee-turn-indicator').style.color = '';
    } else {
        // Multiplayer - Hide 1P elements, show scoreboard
        document.getElementById('fahtzee-score-p1').style.display = 'none';
        document.getElementById('fahtzee-score-cpu').style.display = 'none';

        const scoreboard = document.getElementById('fahtzee-mp-scoreboard');
        scoreboard.style.display = 'flex';
        scoreboard.innerHTML = '';

        for (let i = 0; i < appState.players; i++) {
            const isCurrentPlayer = (i === fahtzeeState.currentPlayer);
            const span = document.createElement('span');
            span.style.background = mpColors[i];
            span.style.padding = '3px 10px';
            span.style.borderRadius = '5px';
            span.style.border = isCurrentPlayer ? '2px solid #fff' : '2px solid transparent';
            span.style.fontWeight = isCurrentPlayer ? 'bold' : 'normal';
            span.innerHTML = `P${i+1}: <strong>${fahtzeeState.playerScores[i]}</strong>`;
            scoreboard.appendChild(span);
        }

        const pColor = mpColors[fahtzeeState.currentPlayer];
        const ind = document.getElementById('fahtzee-turn-indicator');
        if(ind) {
            ind.textContent = `Player ${fahtzeeState.currentPlayer + 1}'s Turn`;
            ind.style.color = pColor;
        }
    }

    // Update Overlays
    updateDiceOverlays();
}

function toggleFahtzeeHold(index) {
    if (fahtzeeState.rollsLeft === 3) {
        // Can't hold before first roll
        document.getElementById('fahtzee-message').textContent = 'Roll the dice first!';
        speak('Roll the dice first!');
        return;
    }
    fahtzeeState.held[index] = !fahtzeeState.held[index];
    SoundFX.play('select');
    if (fahtzeeState.held[index]) {
        speak(`Selected to keep ${fahtzeeState.dice[index]}`);
    }
    renderFahtzeeDice();
    updateDiceGlows();
}

function fahtzeeRoll() {
    if (fahtzeeState.rollsLeft <= 0) {
        document.getElementById('fahtzee-message').textContent = 'No rolls left! Click TAKE POINTS.';
        speak('No rolls left! Click take points.');
        return;
    }

    // Disable buttons during roll
    document.getElementById('fahtzeeRollBtn').disabled = true;
    document.getElementById('fahtzeeScoreBtn').disabled = true;
    appState.isRolling = true;
    refreshScanFocus();

    const msg = document.getElementById('fahtzee-message');
    msg.textContent = 'Rolling...';
    speak('Rolling!');
    SoundFX.play('roll');

    // Logic Reversion: User expects standard "Highlight/Select to HOLD/KEEP".
    const heldData = [];
    const heldCounts = [0, 0, 0, 0, 0, 0, 0];
    
    // Check if this is the final roll to detect "bust" later
    const isFinalGamble = (fahtzeeState.rollsLeft === 1); 

    for (let i = 0; i < 5; i++) {
        if (fahtzeeState.held[i]) {
            heldData.push({ index: i, value: fahtzeeState.dice[i] });
            heldCounts[fahtzeeState.dice[i]]++;
        }
    }
    
    // Helper to calculate longest straight for bust check
    const longestSequence = (d) => {
        const unique = [...new Set(d)].sort((a,b)=>a-b);
        let max = 0, cur = 0, last = -1;
        unique.forEach(v => {
            if (v === last + 1) cur++;
            else cur = 1;
            last = v;
            max = Math.max(max, cur);
        });
        return max;
    };
    const heldSeq = longestSequence(heldData.map(d=>d.value));


    // Roll 3D dice
    throw3DDice(5, heldData, (results) => {
        appState.isRolling = false;
        fahtzeeState.hasRolledThisTurn = true; // Mark that player has rolled
        for (let i = 0; i < 5; i++) {
            // Update only if NOT in heldData (meaning it rolled)
            // heldData contains indices that were KEPT.
            // So if i is NOT in heldData, it rolled.
            const wasKept = heldData.some(h => h.index === i);
            if (!wasKept) {
                fahtzeeState.dice[i] = results[i] || Math.floor(Math.random() * 6) + 1;
                // Also clear the selection (held state) for the rolled dice
                fahtzeeState.held[i] = false;
            }
        }
        fahtzeeState.rollsLeft--;

        // BUST CHECK logic for final roll
        if (isFinalGamble) {
            // Ensure we only bust if they HELD something (attempting a strategy)
            const wasHolding = heldData.length > 0;
            
            if (wasHolding) {
                let busted = true;
                const finalCounts = [0, 0, 0, 0, 0, 0, 0];
                fahtzeeState.dice.forEach(v => finalCounts[v]++);
                
                // 1. Check Set Continuation (freq increased)
                // If aiming for sets, the count of held numbers should go up
                for (let v = 1; v <= 6; v++) {
                    if (heldCounts[v] > 0 && finalCounts[v] > heldCounts[v]) {
                        busted = false;
                        console.log("Safe: Set continuation");
                        break;
                    }
                }
                
                // 2. Check Straight Continuation
                // If the straight sequence got longer
                if (busted) {
                    const finalSeq = longestSequence(fahtzeeState.dice);
                    // Only counts if we were already holding meaningful straight pieces (>=2)
                    // or if we just somehow got a straight 
                    if (finalSeq > heldSeq) {
                         busted = false;
                         console.log("Safe: Straight connection");
                    }
                }
                
                // 3. Combo Rescue (Lucky roll into a high value hand)
                if (busted) {
                    const maxC = Math.max(...finalCounts);
                    // Full House logic
                    const isFH = (finalCounts.includes(3) && finalCounts.includes(2));
                    const isSmall = longestSequence(fahtzeeState.dice) >= 4;
                    
                    if (maxC >= 3 || isFH || isSmall) {
                         busted = false;
                         console.log("Safe: Combo Rescue");
                    }
                }
                
                if (busted) {
                    SoundFX.play('lose');
                    speak('Busted! No improvement.');
                    
                    document.getElementById('fahtzee-message').textContent = 'BUSTED! Turn Score: 0';
                    setTimeout(() => {
                        // Force end turn with 0
                        alert("BUSTED! You didn't improve your hand on the final roll. Turn scores 0.");
                        
                        // Advance turn logic (Duplicated from selectFahtzeeCategory)
                        // In a cleaner refactor, advanceTurn would be a separate function.
                        if (appState.players > 1) {
                             fahtzeeState.playerScores[fahtzeeState.currentPlayer] = fahtzeeState.totalScore; // Unchanged
                             fahtzeeState.currentPlayer = (fahtzeeState.currentPlayer + 1) % appState.players;
                             fahtzeeState.dice = [0,0,0,0,0]; 
                             fahtzeeState.held = [false,false,false,false,false];
                             fahtzeeState.rollsLeft = 3;
                             loadPlayerScorecard(fahtzeeState.currentPlayer); // Reload next player
                             fahtzeeState.totalScore = fahtzeeState.playerScores[fahtzeeState.currentPlayer];
                             
                             renderFahtzeeDice();
                             const pNum = fahtzeeState.currentPlayer + 1;
                             document.getElementById('fahtzee-message').textContent = `Player ${pNum}'s Turn`;
                             speak(`Player ${pNum}'s turn!`);
                        } else {
                             // Single player: Move to AI
                             fahtzeeState.isPlayerTurn = false;
                             renderFahtzeeDice();
                             document.getElementById('fahtzee-message').textContent = "CPU's turn...";
                             setTimeout(fahtzeeAITurn, 2000);
                        }
                    }, 500);
                    return; // EXIT EARLY - Skip button re-enable
                }
            }
        }

        // Re-enable buttons
        document.getElementById('fahtzeeRollBtn').disabled = false;
        document.getElementById('fahtzeeScoreBtn').disabled = false;

        renderFahtzeeDice();

        // Reset scan index to start at first die
        appState.scanIndex = 0;


        // Highlight potential scoring dice logic (Simplified Rules)
        // Default: Hold the "best" dice, but allow user to change

        // Reset held only for newly affected dice if we want strictly standard rules,
        // but for "Simplified" we re-evaluate EVERYTHING.
        // However, users might be annoyed if we uncheck things they really wanted.
        // Compromise: Only apply auto-hold if they didn't manually lock anything?
        // No, simplified means "Help me every turn".

        const counts = [0, 0, 0, 0, 0, 0, 0];
        fahtzeeState.dice.forEach(v => counts[v]++);

        // Determine best keep strategy
        let bestMove = []; // indices to hold

        const hasSequence = (start, len) => {
            for (let i = start; i < start + len; i++) if (counts[i] === 0) return false;
            return true;
        };

        // 1. FAHTZEE (5 of a kind)
        if (Math.max(...counts) === 5) {
            bestMove = [0,1,2,3,4];
        }
        // 2. Large Straight (1-5 or 2-6)
        else if (hasSequence(1, 5) || hasSequence(2, 5)) {
             bestMove = [0,1,2,3,4];
        }
        // 3. Four of a Kind
        else if (Math.max(...counts) === 4) {
             const val = counts.findIndex(c => c === 4);
             fahtzeeState.dice.forEach((d, i) => { if(d === val) bestMove.push(i); });
        }
        // 4. Full House (3 + 2)
        else if (counts.includes(3) && counts.includes(2)) {
             bestMove = [0,1,2,3,4];
        }
        // 5. Small Straight (Sequence of 4)
        else if (hasSequence(1,4) || hasSequence(2,4) || hasSequence(3,4)) {
             // Find which sequence
             let seq = [];
             if(hasSequence(1,4)) seq = [1,2,3,4];
             else if(hasSequence(2,4)) seq = [2,3,4,5];
             else seq = [3,4,5,6];

             // Mark one of each value in sequence
             seq.forEach(val => {
                 const idx = fahtzeeState.dice.findIndex((d, i) => d === val && !bestMove.includes(i));
                 if(idx !== -1) bestMove.push(idx);
             });
        }
        // 6. Three of a kind
        else if (Math.max(...counts) === 3) {
             const val = counts.findIndex(c => c === 3);
             fahtzeeState.dice.forEach((d, i) => { if(d === val) bestMove.push(i); });
        }
        // 7. Pairs or High Match (Simplified "many of same dice")
        else {
             const max = Math.max(...counts);
             if (max >= 2) {
                 // Keep the highest value pair/set
                 let bestVal = 0;
                 for(let i=6; i>=1; i--) {
                     if(counts[i] === max) { bestVal = i; break; }
                 }
                 fahtzeeState.dice.forEach((d, i) => { if(d === bestVal) bestMove.push(i); });
             }
        }

        // Apply our "Helpful AI" suggestion
        // Auto-lock best hand, but PRESERVE existing locks (additive)
        if (fahtzeeState.rollsLeft >= 0) {
             // We do NOT clear held array here. We keep what the user already locked.
             // We only ADD new locks that the AI recommends.
             bestMove.forEach(i => fahtzeeState.held[i] = true);
        }

        // Announce hand
        let handAnnouncement = "";
        const maxC = Math.max(...counts);

        if (maxC === 5) handAnnouncement = "Fahtzee!";
        else if (maxC === 4) handAnnouncement = "Four of a Kind";
        else if (counts.includes(3) && counts.includes(2)) handAnnouncement = "Full House";
        else if (hasSequence(1, 5) || hasSequence(2, 5)) handAnnouncement = "Large Straight";
        else if (hasSequence(1, 4) || hasSequence(2, 4) || hasSequence(3, 4)) handAnnouncement = "Small Straight";
        else if (maxC === 3) handAnnouncement = "Three of a Kind";
        else {
            const sum = fahtzeeState.dice.reduce((a,b)=>a+b, 0);
            handAnnouncement = sum.toString();
        }

        speak(handAnnouncement);

        updateDiceGlows();
    });
}

// Check for notable fahtzee combinations
function checkFahtzeePotential() {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    fahtzeeState.dice.forEach(v => counts[v]++);

    const maxCount = Math.max(...counts);

    if (maxCount === 5) {
        // SoundFX.play('fahtzee'); // Removed duplicate sound trigger
        return 'FAHTZEE!';
    }
    if (maxCount === 4) return 'Four of a kind!';
    if (maxCount === 3) {
        // Check for full house
        if (counts.includes(2)) return 'Full House potential!';
        return 'Three of a kind!';
    }
    // Check for straights
    const hasSequence = (start, len) => {
        for (let i = start; i < start + len; i++) {
            if (counts[i] === 0) return false;
        }
        return true;
    };
    if (hasSequence(1, 5) || hasSequence(2, 5)) return 'Large Straight!';
    if (hasSequence(1, 4) || hasSequence(2, 4) || hasSequence(3, 4)) return 'Small Straight potential!';

    return '';
}

// Highlight dice based on scoring potential
function highlightFahtzeeDice() {
     // Note: DOM-based highlights replaced by updateDiceOverlays() in game loop.
}

function showFahtzeeScorecard() {
    if (fahtzeeState.dice.every(d => d === 0)) {
        document.getElementById('fahtzee-message').textContent = 'Roll first!';
        return;
    }

    const container = document.getElementById('fahtzee-categories');
    container.innerHTML = '';

    // Upper section
    const upperHeader = document.createElement('div');
    upperHeader.style.cssText = 'color:#ffeb3b; font-weight:bold; margin:10px 0 5px 0;';
    upperHeader.textContent = '— UPPER SECTION —';
    container.appendChild(upperHeader);

    let upperTotal = 0;
    for (const key of ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes']) {
        const cat = FAHTZEE_CATEGORIES[key];
        const div = document.createElement('div');
        div.className = 'fahtzee-cat';
        if (fahtzeeState.scorecard[key] !== null) {
            div.classList.add('used');
            upperTotal += fahtzeeState.scorecard[key];
            div.innerHTML = `<span>${cat.name}</span><span class="score">${fahtzeeState.scorecard[key]}</span>`;
        } else {
            const potential = cat.calc(fahtzeeState.dice);
            div.innerHTML = `<span>${cat.name}</span><span class="score">${potential}</span>`;
            div.onclick = () => selectFahtzeeCategory(key);
        }
        container.appendChild(div);
    }

    // Upper bonus display
    const bonusDiv = document.createElement('div');
    bonusDiv.style.cssText = 'color:#aaa; font-size:12px; padding:5px;';
    bonusDiv.textContent = `Upper Total: ${upperTotal}/63 ${upperTotal >= 63 ? '(+35 BONUS!)' : ''}`;
    container.appendChild(bonusDiv);

    // Lower section
    const lowerHeader = document.createElement('div');
    lowerHeader.style.cssText = 'color:#ffeb3b; font-weight:bold; margin:10px 0 5px 0;';
    lowerHeader.textContent = '— LOWER SECTION —';
    container.appendChild(lowerHeader);

    for (const key of ['threeOfAKind', 'fourOfAKind', 'fullHouse', 'smallStraight', 'largeStraight', 'fahtzee', 'chance']) {
        const cat = FAHTZEE_CATEGORIES[key];
        const div = document.createElement('div');
        div.className = 'fahtzee-cat';
        if (fahtzeeState.scorecard[key] !== null) {
            div.classList.add('used');
            div.innerHTML = `<span>${cat.name}</span><span class="score">${fahtzeeState.scorecard[key]}</span>`;
        } else {
            const potential = cat.calc(fahtzeeState.dice);
            div.innerHTML = `<span>${cat.name}</span><span class="score">${potential}</span>`;
            div.onclick = () => selectFahtzeeCategory(key);
        }
        container.appendChild(div);
    }

    document.getElementById('fahtzee-scorecard-overlay').classList.remove('hidden'); // We might not need this anymore if auto-scoring
    // appState.state = 'FAHTZEE_SCORE'; // Removed manual state switch for auto-score
    // appState.scanIndex = 0;
    // refreshScanFocus();
    // speak('Choose a scoring category'); // No longer needed
}

function selectFahtzeeCategory(key) {
    // Comprehensive guards to prevent multi-scoring
    if (fahtzeeState.scorecard[key] !== null) return; // Already scored
    if (fahtzeeState.isScoring) return; // Already scoring - prevent spam
    if (!fahtzeeState.hasRolledThisTurn) return; // Must roll first
    
    // In single player mode, verify it's actually player's turn
    if (appState.players === 1 && !fahtzeeState.isPlayerTurn) return;
    
    // Lock scoring immediately to prevent double-scoring
    fahtzeeState.isScoring = true;

    const cat = FAHTZEE_CATEGORIES[key];
    const score = cat.calc(fahtzeeState.dice);
    fahtzeeState.scorecard[key] = score;

    // Sound and announcement
    if (key === 'fahtzee' && score === 50) {
        SoundFX.play('fahtzee');
        speak(`FAHTZEE! 50 points!`);
        showPopupText('FAHTZEE!', 'win');
    } else if (score > 0) {
        SoundFX.play('score');
        speak(`Scored ${score} points in ${cat.name}`);
        showPopupText(`+${score}`, 'score');
    } else {
        SoundFX.play('select');
        speak(`Scratched ${cat.name} for zero points`);
        showPopupText('SCRATCHED', 'bust');
    }

    // Check for Fahtzee bonus
    if (key === 'fahtzee' && score === 50) {
        // First fahtzee
    } else if (fahtzeeState.scorecard.fahtzee === 50) {
        // Check if current roll is a fahtzee for bonus
        const counts = [0,0,0,0,0,0,0];
        fahtzeeState.dice.forEach(v => counts[v]++);
        if (counts.some(c => c >= 5)) {
            fahtzeeState.fahtzeeBonus += 100;
            SoundFX.play('fahtzee');
            speak('Fahtzee bonus! Plus 100 points!');
            showPopupText('BONUS +100!', 'win');
        }
    }

    // Calculate total
    let total = 0;
    let upperTotal = 0;
    for (const k in fahtzeeState.scorecard) {
        if (fahtzeeState.scorecard[k] !== null) {
            total += fahtzeeState.scorecard[k];
            if (['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'].includes(k)) {
                upperTotal += fahtzeeState.scorecard[k];
            }
        }
    }
    if (upperTotal >= 63 && !fahtzeeState.upperBonus) {
        fahtzeeState.upperBonus = true;
        total += 35;
        SoundFX.play('score');
        speak('Upper section bonus! Plus 35 points!');
        showPopupText("BONUS +35", 'win');
    }
    total += fahtzeeState.fahtzeeBonus;
    fahtzeeState.totalScore = total;

    document.getElementById('fahtzee-scorecard-overlay').classList.add('hidden'); // Ensure hidden
    appState.state = 'GAME'; // Ensure back to GAME state

    // Multiplayer State Handling
    if (appState.players > 1) {
        // Save current card to memory
        savePlayerScorecard(fahtzeeState.currentPlayer);
        fahtzeeState.playerScores[fahtzeeState.currentPlayer] = fahtzeeState.totalScore;

        setTimeout(() => {
            // End Turn / Switch Player
             // Reset dice and round data for next player
            fahtzeeState.dice = [0, 0, 0, 0, 0];
            fahtzeeState.held = [false, false, false, false, false];
            fahtzeeState.rollsLeft = 3;
            fahtzeeState.isScoring = false; // Reset scoring lock
            fahtzeeState.hasRolledThisTurn = false; // Reset roll flag

            // Check if Game Over? (Everyone full?)
            // Just check current player's card for nulls
            const cardFull = Object.values(fahtzeeState.scorecard).every(v => v !== null);

            // Advance Turn
            fahtzeeState.currentPlayer = (fahtzeeState.currentPlayer + 1) % appState.players;

            // Load Next Player Card
            loadPlayerScorecard(fahtzeeState.currentPlayer);
            // Update totalScore view variable
            fahtzeeState.totalScore = fahtzeeState.playerScores[fahtzeeState.currentPlayer];

            // Check if ALL Players finished
            const nextCardFull = Object.values(fahtzeeState.scorecard).every(v => v !== null);
            if (nextCardFull) {
                 // Game Over
                SoundFX.play('win');
                speak('Game Over!');
                showPopupText('GAME OVER', 'win');

                // Find Winner
                let maxScore = -1;
                let winners = [];
                fahtzeeState.playerScores.forEach((s, i) => {
                    if (s > maxScore) { maxScore = s; winners = [i+1]; }
                    else if (s === maxScore) winners.push(i+1);
                });

                const winMsg = `Winner: Player ${winners.join(' & ')} with ${maxScore} points!`;
                setTimeout(() => {
                    alert(winMsg);
                    setAppState('MENU');
                }, 1000);
                return;
            }

            resetTableColor();
            renderFahtzeeDice();
            const pNum = fahtzeeState.currentPlayer + 1;
            const pScore = fahtzeeState.playerScores[fahtzeeState.currentPlayer];
            document.getElementById('fahtzee-message').textContent = `Player ${pNum}'s Turn`;
            speak(`Player ${pNum}'s turn! You have ${pScore} points.`);
            setTimeout(() => refreshScanFocus(false), 100);
        }, 3000);

    } else {
        // Single Player Logic (Player -> CPU)

        setTimeout(() => {
        // Check if game over (Player scorecard full)
        const gameOver = Object.values(fahtzeeState.scorecard).every(v => v !== null);

        if (gameOver) {
             // Game Over
            SoundFX.play('win');
            speak('Game Over!');
            showPopupText('GAME OVER', 'win');
            let msg = "";
            if (fahtzeeState.totalScore > fahtzeeState.aiScore) msg = "You Win!";
            else if (fahtzeeState.aiScore > fahtzeeState.totalScore) msg = "CPU Wins!";
            else msg = "It's a tie!";

            setTimeout(() => {
                alert(`GAME OVER! ${msg} Final: You: ${fahtzeeState.totalScore} vs CPU: ${fahtzeeState.aiScore}`);
                setAppState('MENU');
            }, 1000);
            return;
        }

        // After player scores, CPU takes turn
        fahtzeeState.isPlayerTurn = false;
        fahtzeeState.isScoring = false; // Reset scoring lock
        fahtzeeState.hasRolledThisTurn = false; // Reset roll flag
        resetTableColor();
        renderFahtzeeDice();
        document.getElementById('fahtzee-message').textContent = "CPU's turn...";
        speak(`CPU's turn. CPU has ${fahtzeeState.aiScore} points.`);
            setTimeout(fahtzeeAITurn, 2000);
        }, 3000);
    }
}

// Fahtzee AI logic
function fahtzeeAITurn() {
    resetTableColor();
    const msg = document.getElementById('fahtzee-message');
    msg.textContent = 'CPU rolling...';
    SoundFX.play('roll');

    // Reset held for AI turn
    fahtzeeState.held = [false, false, false, false, false];

    // AI rolls all dice using 3D
    throw3DDice(5, [], (results) => {
        for (let i = 0; i < 5; i++) {
            fahtzeeState.dice[i] = results[i] || Math.floor(Math.random() * 6) + 1;
        }
        renderFahtzeeDice();
        msg.textContent = 'CPU rolled...';

        // Simple AI: roll up to 3 times, then pick best available category
        let rollsLeft = 2;

        function aiDecideAndRoll() {
            if (rollsLeft > 0) {
                // Hold dice that are part of potential scoring combos
                const counts = [0, 0, 0, 0, 0, 0, 0];
                fahtzeeState.dice.forEach(v => counts[v]++);

                // Find the most common value
                let maxCount = 0;
                let maxValue = 0;
                for (let i = 1; i <= 6; i++) {
                    if (counts[i] > maxCount) {
                        maxCount = counts[i];
                        maxValue = i;
                    }
                }

                // Hold dice matching the most common value
                if (maxCount >= 2) {
                    for (let i = 0; i < 5; i++) {
                        fahtzeeState.held[i] = (fahtzeeState.dice[i] === maxValue);
                    }
                }

                // Get held indices
                const heldData = [];
                for (let i = 0; i < 5; i++) {
                    if (fahtzeeState.held[i]) heldData.push({ index: i, value: fahtzeeState.dice[i] });
                }

                // Roll unheld dice using 3D
                throw3DDice(5, heldData, (results2) => {
                    for (let i = 0; i < 5; i++) {
                        if (!fahtzeeState.held[i]) {
                            fahtzeeState.dice[i] = results2[i] || Math.floor(Math.random() * 6) + 1;
                        }
                    }
                    rollsLeft--;
                    renderFahtzeeDice();

                    setTimeout(aiDecideAndRoll, 800);
                });
            } else {
                // Pick best category
                aiSelectCategory();
            }
        }

        setTimeout(aiDecideAndRoll, 800);
    });
}

function aiSelectCategory() {
    const msg = document.getElementById('fahtzee-message');

    // Priority list for breaking ties (same as player auto-score)
    const priorityOrder = [
        'fahtzee', 'fullHouse', 'largeStraight', 'smallStraight', 
        'fourOfAKind', 'threeOfAKind', 
        'sixes', 'fives', 'fours', 'threes', 'twos', 'ones', 
        'chance'
    ];

    // Find best available category
    let bestKey = null;
    let bestScore = -1;

    for (const key in fahtzeeState.aiScorecard) {
        if (fahtzeeState.aiScorecard[key] === null) {
            const cat = FAHTZEE_CATEGORIES[key];
            const score = cat.calc(fahtzeeState.dice);

            if (score > bestScore) {
                bestScore = score;
                bestKey = key;
            } else if (score === bestScore && score > 0) {
                // Tie-breaker
                 const oldIdx = priorityOrder.indexOf(bestKey);
                 const newIdx = priorityOrder.indexOf(key);
                 if (newIdx !== -1 && newIdx < oldIdx) {
                     bestKey = key;
                 }
            }
        }
    }

    // If no scoring options, pick first available (score 0)
    if (bestKey === null || bestScore === 0) {
        for (const key in fahtzeeState.aiScorecard) {
            if (fahtzeeState.aiScorecard[key] === null) {
                bestKey = key;
                bestScore = FAHTZEE_CATEGORIES[key].calc(fahtzeeState.dice);
                break;
            }
        }
    }

    if (bestKey) {
        fahtzeeState.aiScorecard[bestKey] = bestScore;

        if (bestKey === 'fahtzee' && bestScore === 50) {
            SoundFX.play('fahtzee');
            showPopupText('FAHTZEE!', 'win');
        } else if (bestScore > 0) {
            SoundFX.play('score');
            showPopupText(`+${bestScore}`, 'score');
        } else {
            showPopupText('SCRATCHED', 'bust');
            SoundFX.play('select');
        }

        // Calculate AI total
        let total = 0;
        let upperTotal = 0;
        for (const k in fahtzeeState.aiScorecard) {
            if (fahtzeeState.aiScorecard[k] !== null) {
                total += fahtzeeState.aiScorecard[k];
                if (['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'].includes(k)) {
                    upperTotal += fahtzeeState.aiScorecard[k];
                }
            }
        }
        if (upperTotal >= 63 && !fahtzeeState.aiUpperBonus) {
            fahtzeeState.aiUpperBonus = true;
            total += 35;
            showPopupText("BONUS +35", 'win');
        }
        total += fahtzeeState.aiFahtzeeBonus;
        fahtzeeState.aiScore = total;
        
        msg.textContent = `CPU scored ${bestScore} in ${FAHTZEE_CATEGORIES[bestKey].name}`;
        speak(`CPU scored ${bestScore} in ${FAHTZEE_CATEGORIES[bestKey].name}.`);
    }

    renderFahtzeeDice();

    // Check if game is over (both players have filled all 13)
    const playerFilled = Object.values(fahtzeeState.scorecard).every(v => v !== null);
    const aiFilled = Object.values(fahtzeeState.aiScorecard).every(v => v !== null);

    if (playerFilled && aiFilled) {
        setTimeout(() => {
            const winner = fahtzeeState.totalScore > fahtzeeState.aiScore ? 'YOU WIN!' : 
                           fahtzeeState.totalScore < fahtzeeState.aiScore ? 'CPU WINS!' : "IT'S A TIE!";

            if (fahtzeeState.totalScore > fahtzeeState.aiScore) {
                SoundFX.play('win');
                speak(`Game over! You win! ${fahtzeeState.totalScore} to ${fahtzeeState.aiScore}`);
                showPopupText('YOU WIN!', 'win');
            } else if (fahtzeeState.totalScore < fahtzeeState.aiScore) {
                SoundFX.play('lose');
                speak(`Game over! CPU wins. ${fahtzeeState.aiScore} to ${fahtzeeState.totalScore}`);
                showPopupText('CPU WINS', 'win');
            } else {
                speak(`Game over! It's a tie at ${fahtzeeState.totalScore} points!`);
                showPopupText("TIE GAME", 'win');
            }

            msg.textContent = `GAME OVER! ${winner} You: ${fahtzeeState.totalScore} | CPU: ${fahtzeeState.aiScore}`;
            setTimeout(() => {
                setAppState('MENU');
            }, 6000);
        }, 1000);
    } else {
        // Next round - player's turn
        fahtzeeState.round++;
        setTimeout(() => {
            fahtzeeState.dice = [0, 0, 0, 0, 0];
            fahtzeeState.held = [false, false, false, false, false];
            fahtzeeState.rollsLeft = 3;
            fahtzeeState.isPlayerTurn = true;
            fahtzeeState.isScoring = false; // Reset scoring lock
            fahtzeeState.hasRolledThisTurn = false; // Reset roll flag
            renderFahtzeeDice();
            msg.textContent = `Round ${fahtzeeState.round} - Your turn! Click ROLL`;
            speak(`Round ${fahtzeeState.round}. Your turn! You have ${fahtzeeState.totalScore} points.`);
        }, 5000);
    }
}

function initFahtzee() {
    console.log('[FAHTZEE] initFahtzee called, players:', appState.players);
    fahtzeeState.dice = [0, 0, 0, 0, 0];
    fahtzeeState.held = [false, false, false, false, false];
    fahtzeeState.rollsLeft = 3;
    fahtzeeState.round = 1;
    fahtzeeState.currentPlayer = 0; // Initialize before initiative roll
    fahtzeeState.isScoring = false; // Reset scoring lock
    fahtzeeState.hasRolledThisTurn = false; // Reset roll flag

    // Multiplayer Setup
    // We need separate scorecards and bonus flags for each player
    fahtzeeState.playerScores = Array(appState.players).fill(0);
    fahtzeeState.playerScorecards = Array(appState.players).fill(null).map(() => {
         // Create clean scorecard object
         const card = {};
         const keys = Object.keys(fahtzeeState.scorecard || FAHTZEE_CATEGORIES);
         // Need keys. If fahtzeeState.scorecard is defined at init, grab keys.
         // FAHTZEE_CATEGORIES keys is safer.
         Object.keys(FAHTZEE_CATEGORIES).forEach(k => card[k] = null);
         return card;
    });
    fahtzeeState.playerBonus = Array(appState.players).fill(false);
    fahtzeeState.playerFahtzeeBonus = Array(appState.players).fill(0);

    // Legacy Single Player State (keep for compatibility or map to index 0/1)
    fahtzeeState.totalScore = 0;
    fahtzeeState.aiScore = 0;
    fahtzeeState.upperBonus = false;
    fahtzeeState.aiUpperBonus = false;
    fahtzeeState.fahtzeeBonus = 0;
    fahtzeeState.aiFahtzeeBonus = 0;

    // Reset "Main" scorecard used by active player UI logic
    for (const key in fahtzeeState.scorecard) fahtzeeState.scorecard[key] = null;
    for (const key in fahtzeeState.aiScorecard) fahtzeeState.aiScorecard[key] = null;

    // --- RANDOM START (NO INITIATIVE ROLL) ---
    const isSinglePlayer = (appState.players === 1);
    let startVal;

    if (isSinglePlayer) {
        // 50/50 chance for single player vs CPU
        startVal = Math.random() < 0.5; // boolean: true=Player
        speak(startVal ? "You go first!" : "CPU goes first!");
    } else {
        // Random player index
        startVal = Math.floor(Math.random() * appState.players);
        speak(`Player ${startVal + 1} goes first!`);
    }

    // Small delay for speech, then start
    setTimeout(() => {
        console.log('[FAHTZEE] Starting game, startVal:', startVal);
        // Determine Starting Player
        if (appState.players === 1) {
            fahtzeeState.currentPlayer = 0; // 0=Player, 1=CPU
            fahtzeeState.isPlayerTurn = startVal; // boolean
        } else {
            fahtzeeState.currentPlayer = startVal;
            fahtzeeState.isPlayerTurn = true; // Always true
        }

        clearSceneDice();
        renderFahtzeeDice();

         if (appState.players === 1) {
            if (fahtzeeState.isPlayerTurn) {
                document.getElementById('fahtzee-message').textContent = 'Click ROLL to start!';
                speak('Your turn! You have 0 points.');
            } else {
                document.getElementById('fahtzee-message').textContent = "CPU's turn...";
                speak("CPU's turn. CPU has 0 points.");
                setTimeout(fahtzeeAITurn, 1000);
            }
         } else {
             const pNum = fahtzeeState.currentPlayer + 1;
             document.getElementById('fahtzee-message').textContent = `Player ${pNum}'s Turn`;
            speak(`Player ${pNum}'s turn! You have 0 points.`);
            setTimeout(() => refreshScanFocus(false), 50);
         }

        // Load correct scorecard for first player
        loadPlayerScorecard(fahtzeeState.currentPlayer);
    }, 1500);
}

// Helper to swap active scorecard state
function loadPlayerScorecard(playerIdx) {
    // If Single Player Mode
    if (appState.players === 1) {
        // We use fahtzeeState.scorecard for Player and .aiScorecard for CPU
        // Logic updates normally based on isPlayerTurn flag
        return; 
    }

    // Multiplayer Mode
    // Swap the active "fahtzeeState.scorecard" object with the current player's data
    // This allows the rest of the UI code to work without change
    const savedCard = fahtzeeState.playerScorecards[playerIdx];
    // Copy values into reference
    for (const key in fahtzeeState.scorecard) {
        fahtzeeState.scorecard[key] = savedCard[key];
    }
}

// Helper to save current scorecard state
function savePlayerScorecard(playerIdx) {
     if (appState.players === 1) return;

     const currentCard = fahtzeeState.scorecard;
     const targetCard = fahtzeeState.playerScorecards[playerIdx];

     for (const key in currentCard) {
         targetCard[key] = currentCard[key];
     }
}

// Fahtzee event listeners - MOVED TO INLINE ONCLICK HANDLERS
// document.getElementById('fahtzeeRollBtn').addEventListener('click', ...);
// document.getElementById('fahtzeeScoreBtn').addEventListener('click', ...);
// document.getElementById('fahtzeePauseBtn').addEventListener('click', () => setAppState('PAUSE'));
// document.getElementById('fahtzee-cancel-score').addEventListener('click', ...);

// ============================================
// GLOBAL EXPORTS FOR HTML HANDLERS
// ============================================
window.playerYarkleRoll = () => {
    if (typeof yarkleState === 'undefined') return;
    if (!yarkleState.isPlayerTurn) return; // Not player's turn
    if (yarkleState.isBanking) return; // Prevent roll during banking
    yarkleRoll();
};
window.playerYarkleBank = () => {
    if (typeof yarkleState === 'undefined') return;
    if (!yarkleState.isPlayerTurn) return; // Not player's turn
    if (yarkleState.isBanking) return; // Already banking - prevent spam
    if (!yarkleState.hasRolled) return; // Must roll first
    yarkleBank();
};
window.playerFahtzeeRoll = () => {
    if (typeof fahtzeeState === 'undefined') return;
    if (!fahtzeeState.isPlayerTurn) return; // Not player's turn
    if (fahtzeeState.isScoring) return; // Prevent roll during scoring
    fahtzeeRoll();
};
window.playerFahtzeeScore = () => {
     // AUTO-SCORE LOGIC REPLACEMENT
     if (typeof fahtzeeState === 'undefined') return;
     if (!fahtzeeState.isPlayerTurn) return; // Not player's turn
     if (fahtzeeState.isScoring) return; // Already scoring - prevent spam
     if (!fahtzeeState.hasRolledThisTurn) return; // Must roll first

     // Reuse AI Logic to find best score
     const priorityOrder = [
        'fahtzee', 'fullHouse', 'largeStraight', 'smallStraight', 
        'fourOfAKind', 'threeOfAKind', 
        'sixes', 'fives', 'fours', 'threes', 'twos', 'ones', 
        'chance'
     ];

     let bestKey = null;
     let bestScore = -1;

     // 1. Find Max Score across all open categories
    for (const key in fahtzeeState.scorecard) {
        if (fahtzeeState.scorecard[key] === null) {
            const cat = FAHTZEE_CATEGORIES[key];
            const score = cat.calc(fahtzeeState.dice);

            if (score > bestScore) {
                bestScore = score;
                bestKey = key;
            } else if (score === bestScore && score > 0) {
                // Tie-breaker: Use priority order
                // If new key has LOWER index in priority list (higher priority), take it.
                // But wait, bestKey might not be in the list? (It should be)
                const oldIdx = priorityOrder.indexOf(bestKey);
                const newIdx = priorityOrder.indexOf(key);
                if (newIdx !== -1 && newIdx < oldIdx) {
                    bestKey = key;
                }
            }
        }
    }

    // 2. If all remaining categories score 0, must sacrifice one
    if (bestKey === null || bestScore === 0) {
         // Prioritize sacrificing lower section hard ones (Fahtzee, Large Straight) 
         // over easy ones (Chance, Ones) if they are 0.
         // Simple logic: just pick the first available one for now as "best of bad options"
         for (const key in fahtzeeState.scorecard) {
            if (fahtzeeState.scorecard[key] === null) {
                bestKey = key;
                bestScore = FAHTZEE_CATEGORIES[key].calc(fahtzeeState.dice); // Likely 0
                break;
            }
        }
    }

    if (bestKey) {
        const catName = FAHTZEE_CATEGORIES[bestKey].name;
        selectFahtzeeCategory(bestKey); // Reuse existing scoring function

        // Override the message/speech since selectFahtzeeCategory is designed for Click-UI
        // (Actually selectFahtzeeCategory handles speech well, but we might want to emphasize it was auto-picked)
        const msg = `Auto-scored: ${catName} (${bestScore} pts)`;
        document.getElementById('fahtzee-message').textContent = msg;
        // Speak is already called inside selectFahtzeeCategory, so we are good.
    }
};
window.closeFahtzeeScorecard = () => {
    document.getElementById('fahtzee-scorecard-overlay').classList.add('hidden');
};

// GAME INITIALIZATION ON MODE CHANGE
window.initGameMode = function(mode) {
    if (mode === 'Yarkle') {
        initYarkle();
    } else if (mode === 'Fahtzee') {
        initFahtzee();
    }
};

// Stop all game loops and sounds
window.stopAllGameLogic = function() {
    // Stop background music if any
    // Stop specific game intervals

    // Note: We rely on "guard clauses" in async functions (setTimeout callbacks)
    // checking if (appState.state === 'GAME') to abort execution.
    // But we can also clear scene.
    clearSceneDice();

    // Reset scan focus
    focusedDieIndex = -1;
    updateDiceGlows();

    // Reset specific game states to prevent "zombie" logic
    if (typeof yarkleState !== 'undefined') {
        yarkleState.isPlayerTurn = false; // Stop accepting input
    }
    if (typeof fahtzeeState !== 'undefined') {
        fahtzeeState.isPlayerTurn = false;
    }
};

// --- Physics Loop Fix (Matches Basketball Shooter) ---
const clock = new THREE.Clock();
let physicsAccumulator = 0;
const TIME_STEP = 1 / 60;
const GAME_SPEED = 1.6; // Speed up the physics by 60% relative to "Real Time" to counter floaty scale

function animate() {
    try {
    requestAnimationFrame(animate);

    const dt = clock.getDelta();
    // Multiply by GAME_SPEED so the accumulator fills up faster -> more world steps per real second
    const frameTime = Math.min(dt, 0.1) * GAME_SPEED;

    // Update Dice Overlays
    updateDiceOverlays();

    // Only update physics if in GAME mode (Pause freezes simulation)
    if (appState.state === 'GAME') {
        
        physicsAccumulator += frameTime;
        while (physicsAccumulator >= TIME_STEP) {
            world.step(TIME_STEP);
            physicsAccumulator -= TIME_STEP;
        }

        diceObjects.forEach(obj => {
            obj.mesh.position.copy(obj.body.position);
            obj.mesh.quaternion.copy(obj.body.quaternion);

            if(obj.body.position.y < -10) {
                obj.body.position.set(0, 10, 0);
                obj.body.velocity.set(0,0,0);
            }
        });
    }

    hubGraphics.frame(performance.now());
    renderer.render(scene, camera);
    } catch(e) { console.error("Animate Error:", e); }
}

function handleResize() {
    if (!gameArea) return;
    // Force display check
    const width = gameArea.clientWidth;
    const height = gameArea.clientHeight;
    if(width === 0 || height === 0) return;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(hubGraphics.pixelRatio(1, width, height));
    renderer.setSize(width, height);
}

window.addEventListener('resize', handleResize);
hubGraphics.subscribe(() => { hubGraphics.shadows(renderer, scene, true); handleResize(); updateSettingsDisplay(); });

// --- 3D Dice Highlight System ---
// focusedDieIndex and originalDieColors are declared at top of script

function saveDieOriginalColors(dieIndex) {
    const obj = diceObjects[dieIndex];
    if (!obj || !obj.mesh) return;
    if (originalDieColors.has(dieIndex)) return; // Already saved

    const materials = Array.isArray(obj.mesh.material) ? obj.mesh.material : [obj.mesh.material];
    const colors = materials.map(mat => mat && mat.color ? mat.color.getHex() : 0xffffff);
    originalDieColors.set(dieIndex, colors);
}

function setDieHighlight(dieIndex, highlightColor, emissiveColor, emissiveIntensity) {
    const obj = diceObjects[dieIndex];
    if (!obj || !obj.mesh) return;

    // Save original colors first time
    saveDieOriginalColors(dieIndex);

    const materials = Array.isArray(obj.mesh.material) ? obj.mesh.material : [obj.mesh.material];
    materials.forEach((mat, idx) => {
        if (!mat) return;

        // Change the base color of the die
        if (mat.color && highlightColor !== null) {
            mat.color.set(highlightColor);
        }

        // Also apply emissive for extra glow effect
        if (mat.emissive) {
            mat.emissive.set(emissiveColor);
            mat.emissiveIntensity = emissiveIntensity;
        }
    });
}

function restoreDieColor(dieIndex) {
    const obj = diceObjects[dieIndex];
    if (!obj || !obj.mesh) return;

    const savedColors = originalDieColors.get(dieIndex);
    if (!savedColors) return;

    const materials = Array.isArray(obj.mesh.material) ? obj.mesh.material : [obj.mesh.material];
    materials.forEach((mat, idx) => {
        if (!mat) return;
        if (mat.color && savedColors[idx] !== undefined) {
            mat.color.set(savedColors[idx]);
        }
        if (mat.emissive) {
            mat.emissive.set(0x000000);
            mat.emissiveIntensity = 0;
        }
    });
}

function clearAllDiceGlow() {
    diceObjects.forEach((obj, i) => {
        restoreDieColor(i);
    });
}

updateDiceGlows = function() {
    // Update highlight states for all dice based on game state and focus
    diceObjects.forEach((obj, i) => {
        if (!obj || !obj.mesh) return;

        const logicalIndex = obj.mesh.userData.originalIndex;
        let isSelected = false;
        let isLocked = false;
        let isFocused = (focusedDieIndex === i);

        // Check game mode states
        if (appState.gameMode === 'Yarkle' && typeof yarkleState !== 'undefined' && logicalIndex !== undefined) {
            if (yarkleState.held[logicalIndex]) isSelected = true;
            if (yarkleState.locked[logicalIndex]) { isLocked = true; isSelected = false; }
        } else if (appState.gameMode === 'Fahtzee' && typeof fahtzeeState !== 'undefined' && logicalIndex !== undefined) {
            if (fahtzeeState.held[logicalIndex]) isSelected = true;
        }

        // Apply appropriate highlight - changes the entire die color!
        // Priority: locked > (selected+focused combo) > selected > focused > normal
        if (isLocked) {
            // Locked: Dark gray die
            setDieHighlight(i, 0x555555, 0x222222, 0.2);
        } else if (isSelected && isFocused) {
            // Selected AND focused: Bright green to show both states
            setDieHighlight(i, 0x00ff88, 0x88ffbb, 1.2);
        } else if (isSelected) {
            // Held: Bright yellow/gold die
            setDieHighlight(i, 0xffd700, 0xffeb3b, 0.8);
        } else if (isFocused) {
            // Focused/Scanned: Bright cyan/blue die
            setDieHighlight(i, 0x00bfff, 0x4fc3f7, 0.9);
        } else {
            // Normal: Restore original color
            restoreDieColor(i);
        }
    });
}

// --- Dice Overlay System (Invisible Hitboxes for Accessibility) ---
function updateDiceOverlays() {
    const container = document.getElementById('dice-overlays');

    // Container doesn't intercept clicks
    container.style.pointerEvents = 'none';

    if (appState.state !== 'GAME') {
        container.innerHTML = '';
        focusedDieIndex = -1;
        return;
    }

    // Force rebuild if count mismatches
    if (container.children.length !== diceObjects.length) {
        container.innerHTML = '';
        diceObjects.forEach((obj, i) => {
            const div = document.createElement('div');
            div.style.position = 'absolute';
            div.style.width = '100px'; 
            div.style.height = '100px';
            div.style.transform = 'translate(-50%, -50%)'; 
            div.style.borderRadius = '50%';
            div.style.cursor = 'pointer';
            div.style.zIndex = '50';
            div.style.pointerEvents = 'auto';
            // INVISIBLE - no border, no background
            div.style.border = 'none'; 
            div.style.backgroundColor = 'transparent';
            div.setAttribute('data-scan', 'true');
            div.role = "button"; 
            div.tabIndex = 0;
            div.setAttribute('aria-label', `Die ${i+1}`); 
            div.id = `die-overlay-${i}`;

            // Click handler
            div.onclick = (e) => { 
                e.stopPropagation(); 
                handleDieClick(i); 
            };

            // Keyboard handler for scan selection
            div.onkeydown = (e) => { 
                if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') { 
                   e.stopPropagation(); 
                   e.preventDefault(); 
                   handleDieClick(i); 
                }
            };

            // Focus/blur to track which die is scanned
            div.onfocus = () => {
                focusedDieIndex = i;
                updateDiceGlows();
                // Announce the die value
                const val = readDieValueGeneric(diceObjects[i]);
                if (window.NarbeVoiceManager) {
                    window.NarbeVoiceManager.speak(`Die ${i+1}, Value ${val}`);
                }
            };
            div.onblur = () => {
                if (focusedDieIndex === i) {
                    focusedDieIndex = -1;
                    updateDiceGlows();
                }
            };

            // Mouse hover also highlights
            div.onmouseenter = () => {
                focusedDieIndex = i;
                updateDiceGlows();
            };
            div.onmouseleave = () => {
                if (focusedDieIndex === i) {
                    focusedDieIndex = -1;
                    updateDiceGlows();
                }
            };

            container.appendChild(div);
        });
    }

    // Update positions and labels
    diceObjects.forEach((obj, i) => {
        const div = container.children[i];
        if (!div || !obj.mesh) return;

        // Project 3D position to 2D screen
        const pos = obj.mesh.position.clone();
        pos.project(camera);

        const x = (pos.x * 0.5 + 0.5) * container.clientWidth;
        const y = (-pos.y * 0.5 + 0.5) * container.clientHeight;

        // Hide if behind camera
        if (pos.z > 1) {
           div.style.display = 'none';
        } else {
           div.style.display = 'block';
           div.style.left = `${x}px`;
           div.style.top = `${y}px`;

           // Check lock state
           const logicalIndex = obj.mesh.userData.originalIndex;
           let isLocked = false;
           let isSelected = false;

           if (appState.gameMode === 'Yarkle' && typeof yarkleState !== 'undefined' && logicalIndex !== undefined) {
               if (yarkleState.held[logicalIndex]) isSelected = true;
               if (yarkleState.locked[logicalIndex]) isLocked = true;
               // Yarkle Special Rule: Dice cannot be manually held via click (Auto-hold only)
               if (appState.gameMode === 'Yarkle') isLocked = true; // Use locked state to prevent click
           } else if (appState.gameMode === 'Fahtzee' && typeof fahtzeeState !== 'undefined' && logicalIndex !== undefined) {
               if (fahtzeeState.held[logicalIndex]) isSelected = true;
               // In Fahtzee, disable clicks if not player turn
               if (!fahtzeeState.isPlayerTurn) isLocked = true; 
           }

           // Locked dice can't be clicked
           div.style.pointerEvents = isLocked ? 'none' : 'auto';

           // Dynamic label update
           const val = readDieValueGeneric(obj);
           // Logic Update: Selection now means Rolling in Fahtzee
           const selectionLabel = (appState.gameMode === 'Fahtzee') ? "Rolling" : "Held";
           const selSuffix = isSelected ? `, ${selectionLabel}` : "";

           div.setAttribute('aria-label', `Die ${i+1}: Value ${val}${selSuffix}${isLocked ? ", Locked" : ""}`);
           div.title = `Die ${i+1}: Value ${val} ${isSelected ? "("+selectionLabel.toUpperCase()+")" : (isLocked ? "(LOCKED)" : "")}`;
        }
    });

    // Update 3D glows
    updateDiceGlows();
}

function handleDieClick(index) {
     // We passed 'i' which is the index in diceObjects array.
     // We need the LOGICAL index for game state!
     const obj = diceObjects[index];
     if(!obj) return;
     const logicalIndex = obj.mesh.userData.originalIndex;
     if (logicalIndex === undefined) return;

    if (appState.gameMode === 'Yarkle') {
        // Disabled manual hold in Yarkle - Auto score only
        // toggleYarkleHold(logicalIndex); 
    } else if (appState.gameMode === 'Fahtzee') {
        if (typeof fahtzeeState !== 'undefined' && fahtzeeState.isPlayerTurn) {
             toggleFahtzeeHold(logicalIndex);
        }
    }

    // Update glows immediately after state change
    updateDiceGlows();
}

// Start animation loop
animate();
