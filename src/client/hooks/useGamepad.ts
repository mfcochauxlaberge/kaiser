import { useCallback, useEffect, useRef, useState } from 'react';

export type GamepadAction = 'left' | 'right' | 'up' | 'down' | 'confirm' | 'cancel';

interface UseGamepadOptions {
  enabled: boolean;
  onAction: (action: GamepadAction) => void;
}

interface GamepadHapticActuator {
  playEffect?: (
    type: string,
    params: {
      startDelay?: number;
      duration?: number;
      weakMagnitude?: number;
      strongMagnitude?: number;
    }
  ) => Promise<string>;
}

const STICK_DEADZONE = 0.55;
const REPEAT_INITIAL_DELAY_MS = 340;
const REPEAT_INTERVAL_MS = 140;

function formatGamepadName(rawId: string): string {
  const cleaned = rawId.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Manette';
}

function isButtonPressed(gp: Gamepad, idx: number): boolean {
  const btn = gp.buttons[idx];
  return Boolean(btn && (btn.pressed || btn.value > 0.5));
}

function getConnectedGamepads(): Gamepad[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  const raw = navigator.getGamepads();
  const list: Gamepad[] = [];
  for (let i = 0; i < raw.length; i++) {
    const gp = raw[i];
    if (gp && gp.connected) {
      list.push(gp);
    }
  }
  return list;
}

/**
 * Polls connected gamepads (Xbox / Standard Gamepad API) and emits normalized
 * navigation & action events with crisp edge detection and smooth directional repeat.
 *
 * Xbox layout (Standard Gamepad):
 * - D-pad / Left Stick / LB & RB : navigate left / right / up / down
 * - A (button 0)                 : confirm / play / select
 * - B (button 1)                 : cancel pre-selection / focus Passer
 */
export function useGamepad({ enabled, onAction }: UseGamepadOptions) {
  const [connectedGamepad, setConnectedGamepad] = useState<{
    name: string;
    rawId: string;
  } | null>(null);

  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;

  const vibrate = useCallback((duration = 28, weak = 0.16, strong = 0.05) => {
    const pads = getConnectedGamepads();
    for (const gp of pads) {
      const actuator = (gp as Gamepad & { vibrationActuator?: GamepadHapticActuator })
        .vibrationActuator;
      if (actuator && typeof actuator.playEffect === 'function') {
        try {
          void actuator.playEffect('dual-rumble', {
            startDelay: 0,
            duration,
            weakMagnitude: weak,
            strongMagnitude: strong,
          });
        } catch {
          // Ignore unsupported haptics
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setConnectedGamepad(null);
      return;
    }

    let rafId: number | null = null;
    let active = true;

    const prevState: Record<GamepadAction, boolean> = {
      left: false,
      right: false,
      up: false,
      down: false,
      confirm: false,
      cancel: false,
    };

    const nextRepeatAt: Record<'left' | 'right' | 'up' | 'down', number> = {
      left: 0,
      right: 0,
      up: 0,
      down: 0,
    };

    const syncConnectedState = () => {
      const pads = getConnectedGamepads();
      if (pads.length > 0) {
        const primary = pads[0];
        setConnectedGamepad((prev) =>
          prev?.rawId === primary.id
            ? prev
            : { name: formatGamepadName(primary.id), rawId: primary.id }
        );
        return true;
      }
      setConnectedGamepad((prev) => (prev === null ? null : null));
      return false;
    };

    const poll = () => {
      if (!active) return;

      const pads = getConnectedGamepads();
      if (pads.length === 0) {
        setConnectedGamepad((prev) => (prev === null ? null : null));
        rafId = null;
        return;
      }

      if (!document.hidden) {
        const now = performance.now();
        const curr: Record<GamepadAction, boolean> = {
          left: false,
          right: false,
          up: false,
          down: false,
          confirm: false,
          cancel: false,
        };

        for (const gp of pads) {
          // Action buttons (standard Xbox A = 0, B = 1)
          if (isButtonPressed(gp, 0)) curr.confirm = true;
          if (isButtonPressed(gp, 1)) curr.cancel = true;

          // D-pad buttons (standard: 12=Up, 13=Down, 14=Left, 15=Right) + LB(4)/RB(5)
          if (isButtonPressed(gp, 12)) curr.up = true;
          if (isButtonPressed(gp, 13)) curr.down = true;
          if (isButtonPressed(gp, 14) || isButtonPressed(gp, 4)) curr.left = true;
          if (isButtonPressed(gp, 15) || isButtonPressed(gp, 5)) curr.right = true;

          // Left analog stick (axes 0 & 1) — prefer dominant axis to avoid diagonal misfires
          const ax = gp.axes[0] ?? 0;
          const ay = gp.axes[1] ?? 0;
          const absX = Math.abs(ax);
          const absY = Math.abs(ay);
          if (absX > STICK_DEADZONE || absY > STICK_DEADZONE) {
            if (absX >= absY) {
              if (ax < -STICK_DEADZONE) curr.left = true;
              else if (ax > STICK_DEADZONE) curr.right = true;
            } else {
              if (ay < -STICK_DEADZONE) curr.up = true;
              else if (ay > STICK_DEADZONE) curr.down = true;
            }
          }

          // Fallback for Linux/Firefox non-standard Xbox D-pad axes (axes 6 & 7)
          if (gp.mapping !== 'standard' && gp.axes.length >= 8) {
            const dpadX = gp.axes[6] ?? 0;
            const dpadY = gp.axes[7] ?? 0;
            if (dpadX < -0.5) curr.left = true;
            else if (dpadX > 0.5) curr.right = true;
            if (dpadY < -0.5) curr.up = true;
            else if (dpadY > 0.5) curr.down = true;
          }
        }

        // Rising edge only for confirm & cancel
        if (curr.confirm && !prevState.confirm) {
          onActionRef.current('confirm');
        }
        if (curr.cancel && !prevState.cancel) {
          onActionRef.current('cancel');
        }

        // Directional actions: rising edge + smooth repeat while held
        const dirs: Array<'left' | 'right' | 'up' | 'down'> = ['left', 'right', 'up', 'down'];
        for (const dir of dirs) {
          if (curr[dir]) {
            if (!prevState[dir]) {
              onActionRef.current(dir);
              nextRepeatAt[dir] = now + REPEAT_INITIAL_DELAY_MS;
            } else if (now >= nextRepeatAt[dir]) {
              onActionRef.current(dir);
              nextRepeatAt[dir] = now + REPEAT_INTERVAL_MS;
            }
          } else {
            nextRepeatAt[dir] = 0;
          }
        }

        prevState.left = curr.left;
        prevState.right = curr.right;
        prevState.up = curr.up;
        prevState.down = curr.down;
        prevState.confirm = curr.confirm;
        prevState.cancel = curr.cancel;
      }

      rafId = window.requestAnimationFrame(poll);
    };

    const ensurePolling = () => {
      if (syncConnectedState() && rafId === null) {
        rafId = window.requestAnimationFrame(poll);
      }
    };

    const handleConnected = () => ensurePolling();
    const handleDisconnected = () => {
      if (!syncConnectedState() && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    window.addEventListener('gamepadconnected', handleConnected);
    window.addEventListener('gamepaddisconnected', handleDisconnected);
    window.addEventListener('focus', ensurePolling);

    // Check immediately in case the controller was already connected before navigating here
    ensurePolling();

    return () => {
      active = false;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('gamepadconnected', handleConnected);
      window.removeEventListener('gamepaddisconnected', handleDisconnected);
      window.removeEventListener('focus', ensurePolling);
    };
  }, [enabled]);

  return {
    connectedGamepad,
    vibrate,
  };
}
