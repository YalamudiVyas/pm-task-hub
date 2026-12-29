/**
 * Firebase Auth (Google Sign-In) + real-time Cloud Firestore sync
 * for Turtil Ops & Release Hub (Spark free plan — zero credit card).
 *
 * Uses Firestore runTransaction with a monotonic revision counter (`rev`)
 * to prevent silent last-writer-wins overwrites across devices, retries
 * failed saves with exponential backoff, and flushes pending edits on tab hide/close.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  runTransaction,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDytqeFPFRHjKBAcUM9ywG_Tm9nbMePmdQ',
  authDomain: 'turtil-ops-hub.firebaseapp.com',
  projectId: 'turtil-ops-hub',
  storageBucket: 'turtil-ops-hub.firebasestorage.app',
  messagingSenderId: '1001753449429',
  appId: '1:1001753449429:web:0601740537a51500e6e35c',
  measurementId: 'G-30CPWZ0E3H',
};

const WORKSPACE_DOC_PATH = ['workspaces', 'turtil-main'];
const CLIENT_ID = `client-${Math.random().toString(36).slice(2, 10)}`;
const RETRY_DELAYS_MS = [2000, 5000, 15000, 60000];

class CloudSync {
  constructor() {
    this.app = null;
    this.auth = null;
    this.db = null;
    this.user = null;
    this.unsubSnapshot = null;
    this.saveTimer = null;
    this.retryTimer = null;
    this.retryAttempt = 0;
    this.saving = false;
    this.dirty = false;
    this.pendingState = null;
    this.lastSeenRev = 0;
    this.status = 'signed_out'; // signed_out | connecting | synced | syncing | error | conflict
    this.errorMessage = '';
    this.lifecycleBound = false;
    this.callbacks = {
      onStatus: () => {},
      onRemoteState: () => {},
      getLocalState: () => null,
    };
  }

  init(callbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks };
    this.bindLifecycleFlush();
    try {
      this.app = initializeApp(FIREBASE_CONFIG);
      this.auth = getAuth(this.app);
      this.db = getFirestore(this.app);

      // Handle mobile redirect sign-in result if returning from Google OAuth.
      getRedirectResult(this.auth).catch((err) => {
        if (err && err.code) {
          this.setStatus('error', this.friendlyError(err));
        }
      });

      onAuthStateChanged(this.auth, (user) => {
        this.user = user || null;
        this.stopSnapshot();
        clearTimeout(this.saveTimer);
        clearTimeout(this.retryTimer);
        if (user) {
          this.setStatus('connecting', '');
          this.connectWorkspace();
        } else {
          this.dirty = false;
          this.pendingState = null;
          this.setStatus('signed_out', '');
        }
      });
    } catch (err) {
      this.setStatus('error', err?.message || 'Cloud init failed');
    }
  }

  bindLifecycleFlush() {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.flushPendingSave();
      }
    });
    window.addEventListener('pagehide', () => {
      this.flushPendingSave();
    });
  }

  setStatus(status, message = '') {
    this.status = status;
    this.errorMessage = message;
    this.callbacks.onStatus({
      status,
      message,
      email: this.user?.email || '',
      displayName: this.user?.displayName || '',
      dirty: this.dirty,
      rev: this.lastSeenRev,
    });
  }

  friendlyError(err) {
    if (err?.code === 'STALE_REMOTE' || err?.message === 'STALE_REMOTE') {
      return 'Another device saved newer changes. Reload Latest to avoid overwriting them.';
    }
    const code = err?.code || '';
    if (code.includes('permission-denied')) {
      return 'Access denied — verify firestore.rules allowlist includes your Gmail.';
    }
    if (code.includes('unauthorized-domain')) {
      return 'Domain not authorized — add yalamudivyas.github.io in Firebase Auth Settings.';
    }
    if (code.includes('popup-closed-by-user')) {
      return 'Sign-in cancelled.';
    }
    if (code.includes('internal-error')) {
      return 'Google Sign-In blocked by browser/network (hard-refresh Cmd+Shift+R or allow popups for this site).';
    }
    if (code.includes('unavailable') || code.includes('failed-precondition')) {
      return 'Firestore unreachable right now — will retry automatically.';
    }
    return err?.message || 'Sync error';
  }

  async signIn() {
    if (!this.auth) return;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    this.setStatus('connecting', '');
    try {
      await signInWithPopup(this.auth, provider);
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        await signInWithRedirect(this.auth, provider);
      } else {
        this.setStatus('signed_out', this.friendlyError(err));
      }
    }
  }

  async signOut() {
    this.stopSnapshot();
    clearTimeout(this.saveTimer);
    clearTimeout(this.retryTimer);
    this.dirty = false;
    this.pendingState = null;
    if (this.auth) {
      await signOut(this.auth);
    }
  }

  stopSnapshot() {
    if (this.unsubSnapshot) {
      this.unsubSnapshot();
      this.unsubSnapshot = null;
    }
  }

  async connectWorkspace() {
    if (!this.db || !this.user) return;
    const ref = doc(this.db, ...WORKSPACE_DOC_PATH);

    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        this.lastSeenRev = Number(data?.rev) || 0;
        if (data?.state && Array.isArray(data.state.tasks)) {
          this.callbacks.onRemoteState(data.state, { initial: true, rev: this.lastSeenRev });
        }
        this.setStatus('synced', '');
      } else {
        // First-ever login: seed Firestore with current local workspace data via transaction.
        const local = this.callbacks.getLocalState();
        if (local) {
          const cleanState = JSON.parse(JSON.stringify(local));
          await runTransaction(this.db, async (tx) => {
            const cur = await tx.get(ref);
            if (!cur.exists()) {
              tx.set(ref, {
                state: cleanState,
                rev: 1,
                updatedAt: new Date().toISOString(),
                updatedBy: this.user.email || '',
                clientId: CLIENT_ID,
              });
              this.lastSeenRev = 1;
            } else {
              const data = cur.data();
              this.lastSeenRev = Number(data?.rev) || 0;
            }
          });
        }
        this.setStatus('synced', '');
      }

      this.unsubSnapshot = onSnapshot(
        ref,
        (docSnap) => {
          if (!docSnap.exists()) return;
          const data = docSnap.data();
          const remoteRev = Number(data?.rev) || 0;
          // Ignore writes originated from this exact tab to avoid echo loops.
          if (data?.clientId === CLIENT_ID) {
            if (remoteRev > this.lastSeenRev) this.lastSeenRev = remoteRev;
            if (!this.dirty) this.setStatus('synced', '');
            return;
          }
          if (remoteRev > this.lastSeenRev) {
            this.lastSeenRev = remoteRev;
            if (data?.state && Array.isArray(data.state.tasks)) {
              // If user has unsaved local edits while remote moved ahead, surface conflict loudly.
              if (this.dirty || this.status === 'conflict') {
                this.setStatus('conflict', 'Another device saved newer changes while you had unsaved edits.');
              } else {
                this.callbacks.onRemoteState(data.state, { initial: false, rev: remoteRev });
                this.setStatus('synced', '');
              }
            }
          }
        },
        (err) => {
          this.setStatus('error', this.friendlyError(err));
        }
      );
    } catch (err) {
      this.setStatus('error', this.friendlyError(err));
    }
  }

  async reloadLatest() {
    if (!this.db || !this.user) return false;
    clearTimeout(this.saveTimer);
    clearTimeout(this.retryTimer);
    this.retryAttempt = 0;
    this.dirty = false;
    this.pendingState = null;
    this.setStatus('connecting', '');
    try {
      const ref = doc(this.db, ...WORKSPACE_DOC_PATH);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        this.lastSeenRev = Number(data?.rev) || 0;
        if (data?.state && Array.isArray(data.state.tasks)) {
          this.callbacks.onRemoteState(data.state, { initial: true, rev: this.lastSeenRev });
        }
      }
      this.setStatus('synced', '');
      return true;
    } catch (err) {
      this.setStatus('error', this.friendlyError(err));
      return false;
    }
  }

  scheduleSave(state) {
    if (!this.db || !this.user) return;
    this.pendingState = state;
    this.dirty = true;
    if (this.status === 'conflict') {
      // Do not overwrite conflicting remote changes automatically.
      return;
    }
    clearTimeout(this.saveTimer);
    clearTimeout(this.retryTimer);
    this.setStatus('syncing', '');
    this.saveTimer = setTimeout(() => {
      this.commitSave();
    }, 650);
  }

  flushPendingSave() {
    if (!this.db || !this.user || !this.dirty || !this.pendingState) return;
    if (this.status === 'conflict' || this.saving) return;
    clearTimeout(this.saveTimer);
    this.commitSave();
  }

  retryNow() {
    if (!this.db || !this.user) return;
    this.retryAttempt = 0;
    if (this.dirty && this.pendingState && this.status !== 'conflict') {
      this.commitSave();
    } else if (!this.unsubSnapshot) {
      this.connectWorkspace();
    }
  }

  async commitSave() {
    if (!this.db || !this.user || this.saving || !this.pendingState) return;
    if (this.status === 'conflict') return;

    this.saving = true;
    const stateToSave = this.pendingState;
    const cleanState = JSON.parse(JSON.stringify(stateToSave));
    const expectedRev = this.lastSeenRev;
    const ref = doc(this.db, ...WORKSPACE_DOC_PATH);

    try {
      let nextRev = expectedRev + 1;
      await runTransaction(this.db, async (tx) => {
        const snap = await tx.get(ref);
        const remoteRev = snap.exists() ? Number(snap.data()?.rev) || 0 : 0;
        const remoteClient = snap.exists() ? snap.data()?.clientId : '';
        if (remoteRev > expectedRev && remoteClient !== CLIENT_ID) {
          const err = new Error('STALE_REMOTE');
          err.code = 'STALE_REMOTE';
          throw err;
        }
        nextRev = remoteRev + 1;
        tx.set(ref, {
          state: cleanState,
          rev: nextRev,
          updatedAt: new Date().toISOString(),
          updatedBy: this.user?.email || '',
          clientId: CLIENT_ID,
        });
      });

      this.lastSeenRev = nextRev;
      this.retryAttempt = 0;
      if (this.pendingState === stateToSave) {
        this.dirty = false;
        this.pendingState = null;
        this.setStatus('synced', '');
      } else {
        // Newer edits arrived while transaction was in flight; write again.
        this.saving = false;
        this.commitSave();
        return;
      }
    } catch (err) {
      if (err?.code === 'STALE_REMOTE') {
        this.setStatus('conflict', this.friendlyError(err));
      } else {
        const delay = RETRY_DELAYS_MS[Math.min(this.retryAttempt, RETRY_DELAYS_MS.length - 1)];
        this.retryAttempt += 1;
        this.setStatus('error', `${this.friendlyError(err)} (Retrying in ${Math.round(delay / 1000)}s)`);
        clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => {
          if (this.dirty && this.status !== 'conflict') {
            this.commitSave();
          }
        }, delay);
      }
    } finally {
      this.saving = false;
    }
  }
}

export const cloud = new CloudSync();
