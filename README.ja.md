<p align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="Antigravity Chat Manager Logo" />
</p>

<h1 align="center">Antigravity Chat Manager</h1>

<p align="center">
  <strong>Google Antigravity 向けのローカル会話管理プラグイン：Git スタイルの分岐ツリー & グラフ、プロジェクト横断の全文検索、ワンクリック Markdown エクスポート、自動圧縮対策の引き継ぎカード、さらにオプションのワンクリック中国語 UI パッチ & 原状復元を 100% ローカル・トークン消費ゼロで提供します。</strong>
</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md">English</a> ·
  <strong>日本語</strong> ·
  <a href="CHANGELOG.md">変更履歴</a> ·
  <a href="CONTRIBUTING.md">コントリビュート</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Google%20Antigravity-v2.36--v2.38%20%E5%AF%BE%E5%BF%9C%E7%A2%BA%E8%AA%8D%E6%B8%88-0f766e?style=flat-square" alt="Antigravity v2.36-v2.38 対応確認済" />
  <a href="https://github.com/weinibeer/antigravity-chat-manager/actions/workflows/ci.yml"><img src="https://github.com/weinibeer/antigravity-chat-manager/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/%E5%AF%BE%E5%BF%9C%20OS-Windows%20%7C%20macOS%20%7C%20Linux-0284c7?style=flat-square" alt="Windows | macOS | Linux" />
  <img src="https://img.shields.io/badge/Node.js-%E8%BF%BD%E5%8A%A0%E3%82%A4%E3%83%B3%E3%82%B9%E3%83%88%E3%83%BC%E3%83%AB%E4%B8%8D%E8%A6%81%20(%E5%86%85%E8%94%B5%20Node%2024)-339933?style=flat-square" alt="Node 追加インストール不要" />
  <img src="https://img.shields.io/badge/%E3%83%88%E3%83%BC%E3%82%AF%E3%83%B3%E6%B6%88%E8%B2%BB-0%20(%E5%AE%8C%E5%85%A8%E3%83%AD%E3%83%BC%E3%82%AB%E3%83%AB)-2563eb?style=flat-square" alt="トークン消費ゼロ" />
  <img src="https://img.shields.io/badge/License-MIT-64748b?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <img src="docs/screenshots/graph-dark.png" alt="インタラクティブな分岐グラフ（ダークモード）" width="100%" />
</p>

---

## なぜ Antigravity Chat Manager が必要なのか？

高度な AI 開発・デバッグ・設計検証は一直線には進みません。アプローチ A を試したあと第 3 ターンに戻ってアプローチ B を分岐させたり、過去のチャットログからエラー解決策を検索したり、会話全体を Markdown で書き出したり、コンテキスト圧縮が起きる前に要約引き継ぎカードで新しい会話を始めたり——フラットな会話一覧のままでは、こうした検証履歴はすぐに埋もれてしまいます。

**Antigravity Chat Manager** は、Git のような会話分岐管理、ローカル全文検索、ワンクリック Markdown エクスポート、圧縮対策ハンドオフ、そして**オプションのワンクリック中国語 UI パッチ適用・原状復元**を **Google Antigravity** にネイティブ統合します。**完全ローカル動作・LLM 呼び出しなし・トークン消費ゼロ・ホスト側データベース無改変**です。

## 主な機能

- **🈶 オプション：ワンクリック Antigravity 中国語 UI パッチ適用 & 英語原版への復元（バージョン不一致時の任意強制適用に対応）**：
  - プラグイン右上の **`···` メニュー →「Antigravity Chinese UI Patch (CN)」** からいつでも利用可能（Windows `.exe` インストーラーの任意チェックボックスおよび CLI オプションにも対応）。
  - オープンソースプロジェクト [**`antigravity-cn-community/Antigravity-Chinese-Localization`**](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（MIT ライセンス）と連携。ローカルの `app.asar` バージョンを自動検出し、`SHA256SUMS.txt` 検証・原版自動バックアップ（`app.asar.bak.<version>`）・独立プロセスによる安全な差し替え・再起動を実行します。既定では完全一致を要求しつつ、Antigravity 先行更新時にも**リスク警告＋二次確認チェック**のうえ任意で最新パッチを強制適用でき、いつでもワンクリックで原版へ復元できます（Windows `AllSigned` ポリシー・マルチバイトユーザー名対応、ホストバイナリ非同梱）。
- **⚡ ワンクリック即時分岐 & タイムライン履歴ピッカー**：
  - 現在の会話バーにある **`⚡`** を押すだけで、最新ターンから即座に分岐を作成してツリーへ自動登録。
  - **`Branch`** からはタイムライン上で任意の履歴ポイント（`AI 返信ごと` / `自分のプロンプトごと`）を選び、分岐名や目的をメモして自動オープンできます。
- **📄 会話ログのワンクリック Markdown エクスポート**：
  - **単一会話**・**選択ブランチと配下の全サブツリー**・**プロジェクト全体のアーカイブ**（Mermaid 構成図・各ブランチの目的/結論・全やり取り付き）を、コピー・`.md` ダウンロード・プラグイン内 `exports/` へのアトミック保存で出力できます。
- **🔍 プロジェクト横断ローカル全文検索（`Body` / `正文` モード）＋ 右クリックジャンプ & 分岐作成**：
  - 検索欄の **`Body`** をオンにすると、プロジェクト内の全 `transcript.jsonl` をローカルで高速スキャンし、ハイライト付きのスニペットを表示します。クリックで該当 `#N` メッセージへ中央ジャンプし、**ダブルクリックまたは右クリック**からメインウィンドウで会話を直接開いたり、ヒットしたターンからその場で分岐を作成できます。
- **🩺 コンテキスト健全度メーター & 圧縮対策クリーンハンドオフ**：
  - 詳細パネルの **`Notes | Preview`** タブで、現在の会話を切り替えずに他ブランチの内容を閲覧可能。Antigravity 2.37+ のネイティブトークン計測にも対応し（`Healthy` / `Heavy` / `Compaction Risk`）、自動圧縮によるルール忘れを防ぐ編集可能な **Clean Context Handoff** プロンプトをワンクリック生成します（自動送信は一切しません）。
- **🗺️ インタラクティブ分岐グラフ + Mermaid / SVG エクスポート**：
  - ドットグリッドキャンバス上で **ドラッグ移動**・**`Ctrl/Cmd + ホイール` カーソル中心ズーム**・**全体フィット**・サブツリー折りたたみ件数（`+N`）・**Mermaid コードコピー**・**スタンドアロン `.svg` ダウンロード** をサポート。
- **📌 右クリックメニュー・その場リネーム・ピン留め・アーカイブ・日付グループ**：
  - ツリー行やグラフノードの右クリックから、その場リネーム、5 色クイックステータス、ピン留め、アーカイブ非表示、プレビュー、ハンドオフ、Markdown 出力が可能。ツリー表示は **階層ツリー** と **更新日グループ（ピン留め / 今日 / 過去 7 日 / それ以前）** を切り替えられます。
- **🔀 2 会話の並列比較 & ローカル成果物ファイルの直接表示**：
  - 目的・結論のテーブル比較（`⇄` 左右入れ替え）とローカル会話本文の差分比較に対応。成果物欄のローカルファイルパスや URL を Antigravity サイドペインで直接開けます。
- **🌐 ライト / ダーク完全追従 & バイリンガル UI（`EN / 中文`）**：
  - `--ct-*` 独自 CSS トークンによりホストテーマとのスタイル干渉を防止。320px の狭いサイドペインから全画面ビューまで美しく適応します。

### スクリーンショット

#### 🈶 ワンクリック中国語 UI パッチ適用 & 原状復元
<p align="center">
  <img src="docs/screenshots/i18n-localization-dark.png" alt="Antigravity 中国語 UI パッチ適用・復元ダイアログ（ダークモード）" width="88%" />
</p>

#### 会話プレビュー・全文検索・ツリー表示・ブランチ比較
<p align="center">
  <img src="docs/screenshots/v11-preview-light.png" alt="会話プレビュー・コンテキスト健全度（ライトモード）" width="49%" />
  <img src="docs/screenshots/v11-fulltext-search.png" alt="プロジェクト横断ローカル全文検索" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/tree-en-dark.png" alt="ツリービュー（ダークモード・英語 UI）" width="49%" />
  <img src="docs/screenshots/tree-light.png" alt="ツリービュー & 詳細パネル（ライトモード）" width="49%" />
</p>

<p align="center">
  <img src="docs/screenshots/sidepane-light.png" alt="コンパクト 340px サイドペイン" width="30%" />
  <img src="docs/screenshots/fork-timeline.png" alt="履歴ターン選択ダイアログ" width="30%" />
  <img src="docs/screenshots/compare.png" alt="2 ブランチの並列比較" width="38%" />
</p>

---

## 対応環境

| プラットフォーム / ランタイム | サポート状況 | 詳細 |
| --- | --- | --- |
| **Google Antigravity** | **v2.36–v2.38（v2.38.0 実機検証済）** | **Antigravity v2.37–v2.38** で全機能検証済み（MCP Apps / Sidecars / ナノ秒タイムスタンプ / トークン計測 / 中国語 UI ブリッジ） |
| **Windows 10 / 11** | ✅ **実機 E2E 検証済** | 日本語・中国語ユーザー名および `AllSigned` 環境を含め E2E 検証済み；**`AntigravityChatManager-1.3.0-Setup.exe`** + `INSTALL.bat` を提供 |
| **Linux** | ✅ **クロスプラットフォーム対応** | 純粋な Node.js（組み込み `node:sqlite`・`~/.gemini/`）；GitHub Actions `ubuntu-latest` で CI 全通過；`install.sh` 同梱 |
| **macOS** | ✅ **クロスプラットフォーム対応** | 同じ Node.js ランタイムと `~/.gemini/` 構成で動作；`install.sh` 同梱（実機フィードバック歓迎） |
| **Node.js** | **追加導入不要（または ≥ 22.13）** | Antigravity 内蔵 Node 24（`node:sqlite` 組み込み）をそのまま利用可能；単独利用時は `≥ 22.13` |

---

## インストール方法

### 方法 1：Windows `.exe` インストーラー（Windows 推奨）

**事前準備**
- **Google Antigravity** デスクトップ版（`v2.36+`、`v2.37–v2.38` 検証済み）
- **Node.js の別途インストールは不要**：Antigravity 内蔵の Node 24 を自動利用します（既存のシステム Node がある場合は `22.13+` 推奨）

**手順**
1. **ダウンロード**：[GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) から **`AntigravityChatManager-1.3.0-Setup.exe`** をダウンロードします（GitHub Actions により公開ソースから自動ビルドされ、`SHA256SUMS.txt` でハッシュ検証可能）。
2. **Antigravity を完全終了** *（推奨）*：設定ファイル競合を防ぐため、実行中の Antigravity を先に終了します。
3. **インストーラーを起動**：**`AntigravityChatManager-1.3.0-Setup.exe`** をダブルクリックします（**管理者権限 / UAC 不要**、`AllSigned` 実行ポリシーおよびマルチバイトユーザー名パスにも対応）。
   - *SmartScreen について*：個人開発の未署名オープンソース `.exe` のため警告が出る場合があります。「**詳細情報**」→「**実行**」を選択してください（署名不要な方法 2 のスクリプト版も利用できます）。
4. **ウィザードに従って完了**：
   - MIT ライセンスに同意 → 必要に応じて「**Also install Antigravity Chinese UI patch**」をチェック（既定オフ）→ **Next** → **Install** → **Finish**。
   - `%USERPROFILE%\.gemini\config\plugins\antigravity-chat-manager` へ自動配置し、`config.json` のバックアップ作成・Sidecar 有効化・非 ASCII ユーザー名向け `agy-node.cmd` 自動修復＆読み取り専用ロック・Windows 標準アンインストーラー登録まで自動で行います。
5. **Antigravity を起動して利用開始**：
   - **左サイドバー（全画面管理ビュー）**：**Plugins → Antigravity Chat Manager**
   - **会話右側の補助サイドペイン**：任意の会話を開き、右上 **`+`** → **Antigravity Chat Manager**

**アップデート & アンインストール**
- **アップデート**：新版の `Setup.exe` をそのまま上書き実行するだけ（ローカルの分岐記録とメモは完全に保持されます）。
- **アンインストール**：Windows の **設定 → アプリ → インストールされているアプリ** から **`Antigravity Chat Manager`** をアンインストールし、Antigravity を再起動します（`%USERPROFILE%\.gemini\antigravity\plugin_data\antigravity-chat-manager` の分岐データは自動保持されます）。

### 方法 2：クロスプラットフォーム スクリプト版（`installer.zip`）

[GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) から **`AntigravityChatManager-1.3.0-installer.zip`** をダウンロードして解凍します：

- **Windows**：**`INSTALL.bat`** をダブルクリック（アンインストールは `UNINSTALL.bat`）。
- **macOS / Linux**：解凍先ディレクトリで実行：
  ```bash
  bash install.sh              # 中国語 UI パッチも同時に適用する場合: bash install.sh --localize-zh
  # アンインストール: bash uninstall.sh
  ```

インストール後、**Google Antigravity** を完全に再起動してください。

### 方法 3：標準プラグイン ZIP（`agy` CLI）

[GitHub Releases](https://github.com/weinibeer/antigravity-chat-manager/releases/latest) から **`AntigravityChatManager-1.3.0-plugin.zip`** を解凍し、`plugin.json` のあるフォルダで実行します：

```bash
agy plugin validate --strict .
agy plugin install .
agy plugin list
```

### 方法 4：ソースコードからのビルド & パッケージング

```bash
git clone https://github.com/weinibeer/antigravity-chat-manager.git
cd antigravity-chat-manager
npm ci
npm run build
npm run package
```

`release/` に **`AntigravityChatManager-1.3.0-installer.zip`**、**`AntigravityChatManager-1.3.0-plugin.zip`**、`SHA256SUMS.txt` が生成されます。

---

## キーボードショートカット

| ショートカット | 動作 |
| --- | --- |
| `/` または `Ctrl+K` / `Cmd+K` | 検索欄にフォーカス |
| `Ctrl+S` / `Cmd+S` | 現在のブランチメモを保存 |
| `1` / `2` / `3` | **ツリー / グラフ / レビュー** ビュー切り替え |
| `f` | **分岐作成** ダイアログを開く（サイドペイン内） |
| `Esc` | 検索クリア / メニューを閉じる / 狭い画面で一覧へ戻る |
| ノード・行を `ダブルクリック` | Antigravity で対象会話を直接開く |
| `Ctrl / Cmd + ホイール` | カーソル位置基準で分岐グラフをズーム |
| キャンバスの空き領域を `ドラッグ` | 分岐グラフをパン移動 |

---

## アーキテクチャと安全性

- **ホスト側カタログの完全読み取り専用**：Antigravity の `conversation_summaries.db` は一切書き換え・ロックしません。WAL 稼働時は一時スナップショット経由で安全に読み込みます。
- **ゼロ通信・ゼロトークン消費**：LLM API の呼び出しや外部送信を行わず、会話やメモはすべてローカルに留まります。
- **トランザクション整合性**：分岐関係・一括ステータス変更・Undo・JSON バックアップはすべて SQLite トランザクション（`BEGIN IMMEDIATE`）と循環検出で保護されています。
- **安全なオプトイン UI パッチ**：中国語 UI パッチは明示的な確認とバージョン完全一致・`SHA256SUMS.txt` 検証を必須とし、`app.asar.bak.<version>` の自動バックアップからいつでも復元できます。

## 開発とテスト

```bash
npm ci          # 依存関係をインストール
npm run build   # esbuild で MCP サーバー・Sidecar・単一ファイル UI をビルド
npm test        # 全ユニット / トランザクション / MCP / 検索 / ローカライズ / Playwright UI テストを実行
npm run package # リリース用 ZIP と SHA256SUMS.txt を生成
```

## クレジット & 上流プロジェクト

- **Antigravity 中国語 UI ローカライズ**：本プラグインのオプション中国語 UI パッチ機能は [**antigravity-cn-community/Antigravity-Chinese-Localization**](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)（MIT License, Copyright © 2026 `aabbWei` & `antigravity-cn-community` contributors）を利用しています。本リポジトリおよび配布アーカイブに上流の `app.asar` バイナリは一切同梱せず、ユーザーの明示的な確認後に上流 GitHub Releases から直接取得・SHA256 検証します。

## ライセンス

[MIT License](LICENSE)
