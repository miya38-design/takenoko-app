/**
 * Firebase 設定（テンプレート）
 *
 * 使い方：このファイルを firebase-config.js という名前でコピーし、値を書き換える。
 *   Firebase コンソール > プロジェクトの設定 > マイアプリ の「SDK の設定と構成」に表示される値です。
 *
 * firebase-config.js が無い・値が未設定のときは、この端末のブラウザ（localStorage）だけに保存して動きます。
 * GitHub Pages へのデプロイ時は、GitHub Actions が Secrets からこのファイルを自動生成します。
 */
window.TAKENOKO_FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID",
};
