/** NARBE Racer — independent cameras for each player's view. */
NK.camera = (function () {
  'use strict';
  const U = NK.util;
  const pos = new THREE.Vector3(), target = new THREE.Vector3();
  const WORLD_UP = new THREE.Vector3(0, 1, 0), upBack = new THREE.Vector3(), upFwd = new THREE.Vector3(), upWant = new THREE.Vector3();
  const localEye = new THREE.Vector3(), localAim = new THREE.Vector3();
  const focus = new THREE.Vector3(), inverse = new THREE.Quaternion();
  function world(view) { return view.world || (NK.debug && NK.debug.race() && NK.debug.race().world); }
  /** Cameras outside the chase view stay level. */
  function level(view) { if (view.up) view.up.copy(WORLD_UP); view.camera.up.copy(WORLD_UP); }
  function fit(view) {
    const camera = view.camera;
    view.narrow = U.clamp((0.95 - camera.aspect) / 0.5, 0, 1);
    const fov = 55 + view.narrow * 27;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    return view.narrow;
  }
  function aim(view, dt, snap) {
    const camera = view.camera;
    if (!view.look) view.look = target.clone();
    const k = snap ? 1 : 1 - Math.exp(-7 * dt);
    camera.position.lerp(pos, k); view.look.lerp(target, k);
    camera.lookAt(view.look);
  }
  // The long chase sightline can reach the opposite wall of a corkscrew
  // before the kart starts rolling. Blend the ordinary road into the
  // kart's local view, so the camera enters and exits with the driver.
  function chasePoint(W, s, x, out) {
    if (W.sectionAt?.(s)?.kind !== 'corkscrew') return W.pointAt(s, x, out);
    const f = W.frameAt(s);
    out.copy(f.pos).addScaledVector(f.right, x);
    out.y -= x * Math.sin(f.bank);
    return out;
  }
  function chase(view, racer, dt, snap) {
    const W = world(view); if (!W) return;
    const narrow = fit(view);
    // Offsets are metres of road as driven (they differ round a loop).
    const shift = W.shiftS || ((p, m) => p + m);
    // Round a loop's circle the view tucks in close, so the kart stays on screen.
    const tight = W.loopBlend ? W.loopBlend(racer.progress) : 0;
    const back = U.lerp(12.5, 9, tight), ahead = U.lerp(25, 9, tight);
    const sBack = shift(racer.progress, -back - narrow * 5.5), sFwd = shift(racer.progress, ahead + narrow * 3);
    // Only a real jump lifts the view this much (the rescue drone keeps the old, gentle lift).
    const air = racer.airT > 0 ? U.clamp(racer.y || 0, 0, 14) : 0;
    const lift = racer.airT > 0 ? air * 0.8 : Math.min(racer.y || 0, 7) * 0.35;
    const zone = W.sectionAt && W.sectionAt(racer.progress);
    const rolling = zone && zone.kind === 'corkscrew';
    if (W.upAt) { W.upAt(sBack, upBack, racer.x); W.upAt(sFwd, upFwd, racer.x); } else { upBack.copy(WORLD_UP); upFwd.copy(WORLD_UP); }
    const inLoop = !!(W.inLoop && (W.inLoop(racer.progress) || W.inLoop(sBack) || W.inLoop(sFwd)));
    if (!inLoop) { upBack.copy(WORLD_UP); upFwd.copy(WORLD_UP); }
    // Airborne, the camera rises with the kart and looks down past it into
    // whatever it is flying over.
    // Keep the view on the chosen side, even for the lane by the divider.
    const laneX = (s, factor) => W.routeAt && W.routeAt(s, racer.x) ? racer.x : racer.x * factor;
    chasePoint(W, sBack, laneX(sBack, 0.72), pos).addScaledVector(upBack, U.lerp(7.4, 4.8, tight) + narrow * 2.5 + lift);
    chasePoint(W, sFwd, laneX(sFwd, 0.28), target).addScaledVector(upFwd, U.lerp(1.9, 0.6, tight) + air * 0.5 + Math.min(0, racer.y || 0) * 0.9);
    if (NK.game && NK.game.settings.get('shake') && racer.wobbleT > 0) pos.x += Math.sin(racer.wobbleT * 45) * 0.10;
    // Roll with the road: all the way round a loop, partly on a steep berm.
    if (W.upAt) {
      W.upAt(racer.progress, upWant, racer.x);
      if (rolling || (zone && zone.kind === 'halfpipe')) {
        const d = U.mod(racer.progress - zone.s0, W.L);
        const blend = U.smoothstep(U.clamp(Math.min(d, zone.len - d) / 16, 0, 1));
        const o = W.loopPose(racer.progress, racer.x);
        // Stay inside the helix. A distant point on its far wall would
        // otherwise pull the camera through the road during inversion.
        localEye.copy(o.pos).addScaledVector(o.forward, -11 - narrow * 4).addScaledVector(o.up, 6 + narrow * 2);
        localAim.copy(o.pos).addScaledVector(o.forward, 12).addScaledVector(o.up, 1.65);
        pos.lerp(localEye, blend);
        target.lerp(localAim, blend);
        if (!rolling) upWant.lerp(WORLD_UP, 0.55).normalize();
      } else if (!inLoop) {
        // The berm lean is extra motion: Camera Shake off keeps the horizon level.
        const lean = !(NK.game && NK.game.settings && NK.game.settings.get('shake') === false);
        const f = W.frameAt(racer.progress), k = lean ? U.clamp((Math.abs(f.bank) - 0.24) / 0.4, 0, 1) * 0.55 : 0;
        upWant.lerp(WORLD_UP, 1 - k).normalize();
      }
    } else upWant.copy(WORLD_UP);
    if (!view.up) view.up = upWant.clone();
    view.up.lerp(upWant, snap ? 1 : 1 - Math.exp(-(rolling ? 14 : 6) * dt)).normalize();
    view.camera.up.copy(view.up);
    aim(view, rolling ? dt * 2.2 : dt, snap);
    // At a steep crest the far look-ahead point can rise faster than the
    // kart. Limit the final aim in camera space to keep a margin for the HUD.
    const cam = view.camera;
    W.pointAt(racer.progress, racer.x, focus);
    focus.y += racer.y || 0;
    focus.sub(cam.position).applyQuaternion(inverse.copy(cam.quaternion).invert());
    if (focus.z < 0) {
      const top = Math.tan(cam.fov * Math.PI / 360);
      const ax = Math.atan2(focus.x, -focus.z), ay = Math.atan2(focus.y, -focus.z);
      const side = Math.atan(top * cam.aspect * 0.68);
      cam.rotateY(U.clamp(ax, -side, side) - ax);
      cam.rotateX(ay - U.clamp(ay, -Math.atan(top * 0.58), Math.atan(top * 0.35)));
    }
  }
  function intro(view, W, t) {
    level(view);
    const narrow = fit(view), distance = 12 + narrow * 5.5;
    const s = view.racer ? view.racer.progress : -30;
    const x = view.racer ? view.racer.x : 0;
    W.pointAt(s, x, target); target.y += 1.2;
    const f = W.frameAt(s), angle = Math.max(0, 1 - t / 2.5) * 1.0;
    pos.copy(target).addScaledVector(f.forward, -distance * Math.cos(angle)).addScaledVector(f.right, distance * Math.sin(angle)); pos.y += 6.8 + narrow * 2.5;
    aim(view, 1, true);
  }
  function finish(view, racer, dt) {
    level(view);
    const narrow = fit(view), distance = 10 + narrow * 5;
    view.orbit = (view.orbit || 0) + dt * 0.28;
    const W = world(view); W.pointAt(racer.progress, racer.x, target); target.y += 1.1;
    const f = W.frameAt(racer.progress);
    pos.copy(target).addScaledVector(f.forward, -distance * Math.cos(view.orbit)).addScaledVector(f.right, distance * Math.sin(view.orbit)); pos.y += 5.3 + narrow * 2;
    aim(view, dt, false);
  }
  function attract(view, W, t) {
    if (view.racer) { chase(view, view.racer, 1 / 60, true); return; }
    level(view);
    const s = t * 15; W.pointAt(s, 0, target); target.y += 1;
    W.pointAt(s - 24, 7, pos); pos.y += 13; aim(view, 1, true);
  }
  function podium(view, anchor, t) {
    level(view);
    target.copy(anchor); target.y += 2;
    const slot = NK.main.showcaseRect(), scale = slot ? Math.max(1, 1.4 / (slot.width / slot.height)) : 1;
    pos.copy(anchor); pos.x += Math.sin(t * 0.18) * 2.5; pos.y += 6 * scale; pos.z -= 15 * scale;
    aim(view, 1, true);
  }
  return { fit, chase, intro, finish, attract, podium };
})();
