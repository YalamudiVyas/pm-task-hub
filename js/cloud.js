/**
 * Firebase Auth (Google Sign-In) + real-time Cloud Firestore sync
 * for Turtil Ops & Release Hub (Spark free plan — zero credit card).
 *
 * All data lives in a single document: workspaces/turtil-main
 * Security is enforced via Firestore Security Rules (see firestore.rules).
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
  setDoc,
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

class CloudSync {
  constructor() {
    this.app = null;
    this.auth = null;
    this.db = null;
    this.user = null;
    this.unsubSnapshot = null;
    this.saveTimer = null;
    this.status = 'signed_out'; // signed_out | connecting | synced | syncing | error
    this.errorMessage = '';
    this.callbacks = {
      onStatus: () => {},
      onRemoteState: () => {},
      getLocalState: () => null,
    };
  }

  init(callbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks };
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
        if (user) {
          this.setStatus('connecting', '');
          this.connectWorkspace();
        } else {
          this.setStatus('signed_out', '');
        }
      });
    } catch (err) {
      this.setStatus('error', err?.message || 'Cloud init failed');
    }
  }

  setStatus(status, message = '') {
    this.status = status;
    this.errorMessage = message;
    this.callbacks.onStatus({
      status,
      message,
      email: this.user?.email || '',
      displayName: this.user?.displayName || '',
    });
  }

  friendlyError(err) {
    const code = err?.code || '';
    if (code.includes('permission-denied')) {
      return 'Access denied — publish firestore.rules with your Gmail allowed.';
    }
    if (code.includes('unauthorized-domain')) {
      return 'Domain not authorized — add yalamudivyas.github.io in Firebase Auth Settings.';
    }
    if (code.includes('popup-closed-by-user')) {
      return 'Sign-in cancelled.';
    }
    if (code.includes('unavailable') || code.includes('failed-precondition')) {
      return 'Firestore not ready — create Firestore Database in Firebase Console.';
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
        if (data?.state && Array.isArray(data.state.tasks)) {
          this.callbacks.onRemoteState(data.state);
        }
        this.setStatus('synced', '');
      } else {
        // First-ever login: seed Firestore with the user's current local browser data!
        const local = this.callbacks.getLocalState();
        if (local) {
          await setDoc(ref, {
            state: local,
            updatedAt: new Date().toISOString(),
            updatedBy: this.user.email || '',
            clientId: CLIENT_ID,
          });
        }
        this.setStatus('synced', '');
      }

      this.unsubSnapshot = onSnapshot(
        ref,
        (docSnap) => {
          if (!docSnap.exists()) return;
          const data = docSnap.data();
          // Ignore writes originated from this exact tab to avoid echo loops.
          if (data?.clientId === CLIENT_ID) {
            this.setStatus('synced', '');
            return;
          }
          if (data?.state && Array.isArray(data.state.tasks)) {
            this.callbacks.onRemoteState(data.state);
            this.setStatus('synced', '');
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

  scheduleSave(state) {
    if (!this.db || !this.user || this.status === 'error') return;
    clearTimeout(this.saveTimer);
    this.setStatus('syncing', '');
    this.saveTimer = setTimeout(async () => {
      try {
        const ref = doc(this.db, ...WORKSPACE_DOC_PATH);
        // Strip undefined values safely via JSON roundtrip before Firestore write.
        const cleanState = JSON.parse(JSON.stringify(state));
        await setDoc(ref, {
          state: cleanState,
          updatedAt: new Date().toISOString(),
          updatedBy: this.user?.email || '',
          clientId: CLIENT_ID,
        });
        this.setStatus('synced', '');
      } catch (err) {
        this.setStatus('error', this.friendlyError(err));
      }
    }, 650);
  }
}

export const cloud = new CloudSync();
