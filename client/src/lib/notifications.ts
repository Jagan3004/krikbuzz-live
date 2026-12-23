import { BallEvent } from '../types';

export async function registerPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

export async function requestWicketNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function sendWicketPushNotification(
  ball: BallEvent,
  matchTitle: string,
  swReg: ServiceWorkerRegistration | null
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const title = `WICKET! ${ball.dismissedPlayerName ?? ball.strikerName} OUT`;
  const body = `${matchTitle} • ${ball.battingTeam} ${ball.scoreRuns}/${ball.scoreWickets} (${ball.oversStr} ov) — ${ball.commentary}`;

  try {
    if (swReg && 'showNotification' in swReg) {
      await swReg.showNotification(title, {
        body,
        icon: '/icon.svg',
        badge: '/icon.svg',
        tag: `wicket-${ball.matchId}-${ball.seq}`,
      });
      return;
    }
    new Notification(title, { body, icon: '/icon.svg', tag: `wicket-${ball.matchId}-${ball.seq}` });
  } catch {
    // Fallback cleanly if notifications are restricted by browser context
  }
}
