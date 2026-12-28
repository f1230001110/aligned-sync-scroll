import { App, MarkdownFileInfo, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, WorkspaceLeaf } from 'obsidian';

interface SyncScrollSettings {
	enabled: boolean;
	startLineA: number;
	startLineB: number;
	filePathA: string;
	filePathB: string;
	mode: 'start-line' | 'heading-order' | 'heading-text' | 'heading-auto';
}

const DEFAULT_SETTINGS: SyncScrollSettings = {
	enabled: false,
	startLineA: 0,
	startLineB: 0,
	filePathA: '',
	filePathB: '',
	mode: 'start-line'
}

export default class SyncScrollPlugin extends Plugin {
	declare settings: SyncScrollSettings;
	statusBarItem!: HTMLElement;
	scrollListeners: Array<() => void> = [];
	// 記錄上一次由插件程式設定捲動位置的目標，用來分辨「同步造成的捲動事件」
	// 與使用者真的捲動，避免互相觸發，又不漏掉快速捲動的後續事件。
	lastProgrammatic: { dom: HTMLElement; top: number; at: number } | null = null;
	
	async onload() {
		await this.loadSettings();

		// 添加狀態欄項目
		this.statusBarItem = this.addStatusBarItem();
		this.statusBarItem.addClass('plugin-sync-scroll');
		this.statusBarItem.title = '左鍵：開關同步；右鍵：切換同步模式';
		this.registerDomEvent(this.statusBarItem, 'click', () => this.toggleSyncScroll());
		this.registerDomEvent(this.statusBarItem, 'contextmenu', (evt: MouseEvent) => { evt.preventDefault(); this.cycleMode(); });
		this.updateStatusBar();

		// 添加命令
		this.addCommand({
			id: 'toggle-sync-scroll',
			name: '切換同步滾動',
			callback: () => {
				this.toggleSyncScroll();
			}
		});

		this.addCommand({
			id: 'cycle-sync-mode',
			name: '切換同步模式（起始行／標題順序／標題文字／標題自動）',
			callback: () => this.cycleMode()
		});

		// 用 checkCallback 而非 editorCallback：editorCallback 命令只在編輯模式
		// 出現在命令面板，閱讀模式對照文件時反而標不了起始行。
		this.addCommand({
			id: 'set-start-line-a',
			name: '設定文件A起始行',
			checkCallback: (checking: boolean) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view) return false;
				if (!checking) this.setStartLineFromView('A', view);
				return true;
			}
		});

		this.addCommand({
			id: 'set-start-line-b',
			name: '設定文件B起始行',
			checkCallback: (checking: boolean) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view) return false;
				if (!checking) this.setStartLineFromView('B', view);
				return true;
			}
		});

		// 添加設置頁面
		this.addSettingTab(new SyncScrollSettingTab(this.app, this));

		// 監聽工作區變化
		this.registerEvent(
			this.app.workspace.on('layout-change', () => {
				if (this.settings.enabled) {
					this.setupSyncScroll();
				}
			})
		);

		// 監聽文件切換
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', () => {
				if (this.settings.enabled) {
					this.setupSyncScroll();
				}
			})
		);

		// 重新載入時若保存的狀態是開啟，等版面就緒就直接註冊監聽，
		// 不要等下一次版面或分頁切換事件（狀態列顯示開卻沒同步）。
		this.app.workspace.onLayoutReady(() => {
			if (this.settings.enabled) {
				this.setupSyncScroll();
			}
		});
	}

	onunload() {
		this.cleanupScrollListeners();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.updateStatusBar();
	}

	updateStatusBar() {
		const modeLabel = {
			'start-line': '起始行',
			'heading-order': '標題順序',
			'heading-text': '標題文字',
			'heading-auto': '標題自動'
		}[this.settings.mode];
		this.statusBarItem.setText(this.settings.enabled ? `🔄 同步滾動: 開（${modeLabel}）` : '🔄 同步滾動: 關');
	}

	cycleMode() {
		const order: SyncScrollSettings['mode'][] = ['start-line', 'heading-order', 'heading-text', 'heading-auto'];
		const next = order[(order.indexOf(this.settings.mode) + 1) % order.length];
		this.settings.mode = next;
		this.saveSettings();
		const label = { 'start-line': '起始行對齊', 'heading-order': '標題對齊（依順序）', 'heading-text': '標題對齊（依文字）', 'heading-auto': '標題對齊（自動）' }[next];
		new Notice(`同步模式：${label}`);
		if (this.settings.enabled) this.setupSyncScroll();
	}

	toggleSyncScroll() {
		this.settings.enabled = !this.settings.enabled;
		this.saveSettings();
		
		if (this.settings.enabled) {
			this.setupSyncScroll();
			new Notice('同步滾動已開啟');
		} else {
			this.cleanupScrollListeners();
			new Notice('同步滾動已關閉');
		}
	}

	// 編輯模式取游標所在行；閱讀模式沒有游標，取畫面最上方可見區塊的行號。
	setStartLineFromView(file: 'A' | 'B', view: MarkdownView) {
		let lineNumber = 0;
		if (view.getMode() === 'preview') {
			lineNumber = this.getFirstVisibleLine(view);
		} else {
			lineNumber = view.editor.getCursor().line;
		}
		this.setStartLine(file, lineNumber, view);
	}

	getFirstVisibleLine(view: MarkdownView): number {
		const scrollDom = this.getScrollDom(view);
		if (!scrollDom) return 0;
		const found = this.findFirstVisibleLine(view, scrollDom);
		if (found !== null) return found;
		// 找不到行號標記（例如整篇是一個大段落）時，用捲動比例估算
		try {
			const lineCount = Math.max(1, view.editor.lineCount());
			return Math.min(lineCount - 1, Math.round((scrollDom.scrollTop / scrollDom.scrollHeight) * lineCount));
		} catch (e) {
			return 0;
		}
	}

	// Obsidian 閱讀模式是虛擬捲動，畫面上的 data-line 只有清單項目的相對行號，
	// 不可當絕對行號用；改讀 renderer 的 sections（每段有起始行與高度）。
	getPreviewSections(view: MarkdownView): Array<{ startLine: number; lines: number; height: number }> | null {
		try {
			const renderer = (view as any).previewMode?.renderer;
			const sections = renderer?.sections;
			if (!Array.isArray(sections) || sections.length === 0) return null;
			const topSpace = typeof renderer.topSpace === 'number' ? renderer.topSpace : 0;
			const out: Array<{ startLine: number; lines: number; height: number }> = [];
			if (topSpace > 0) out.push({ startLine: 0, lines: 0, height: topSpace });
			for (const s of sections) {
				if (typeof s?.start?.line !== 'number' || typeof s?.height !== 'number') return null;
				out.push({ startLine: s.start.line, lines: s.lines || 0, height: s.height });
			}
			return out;
		} catch (e) {
			return null;
		}
	}

	// 找第一個與可視範圍相交的區塊；畫面頂部落在區塊間留白時，
	// 取留白下方第一個區塊（已離開畫面的上一區塊不算）。
	// 完全沒有行號標記時回傳 null，交給呼叫端估算。
	findFirstVisibleLine(view: MarkdownView, scrollDom: HTMLElement): number | null {
		const sections = this.getPreviewSections(view);
		if (sections) {
			let acc = 0;
			for (const s of sections) {
				if (acc + s.height > scrollDom.scrollTop) {
					if (s.lines <= 0 || s.height <= 0) return s.startLine;
					const frac = Math.max(0, (scrollDom.scrollTop - acc) / s.height);
					return s.startLine + Math.min(s.lines - 1, Math.floor(frac * s.lines));
				}
				acc += s.height;
			}
			return sections[sections.length - 1].startLine;
		}
		const domRect = scrollDom.getBoundingClientRect();
		const blocks = Array.from(view.containerEl.querySelectorAll<HTMLElement>('[data-line]'))
			.map(el => ({ line: parseInt(el.dataset.line || '-1', 10), rect: el.getBoundingClientRect() }))
			.filter(b => b.line >= 0)
			.sort((a, b) => a.line - b.line);
		if (blocks.length === 0) return null;
		for (const b of blocks) {
			if (b.rect.bottom > domRect.top) return b.line;
		}
		return blocks[blocks.length - 1].line;
	}

	setStartLine(file: 'A' | 'B', lineNumber: number, view: MarkdownFileInfo | MarkdownView) {
		const filePath = view.file?.path || '';
		
		if (file === 'A') {
			this.settings.startLineA = lineNumber;
			this.settings.filePathA = filePath;
		} else {
			this.settings.startLineB = lineNumber;
			this.settings.filePathB = filePath;
		}
		
		this.saveSettings();
		new Notice(`文件${file}起始行已設定為第${lineNumber + 1}行`);
	}

	setupSyncScroll() {
		this.cleanupScrollListeners();
		
		if (!this.settings.enabled) return;

		const markdownViews = this.getMarkdownViews();
		if (markdownViews.length < 2) {
			return;
		}

		// 優先用標記起始行時存下的檔名配對，開三個以上分頁也不會配錯；
		// 沒標記或找不到對應分頁時，退回取前兩個。
		const byPath = (path: string) => path
			? markdownViews.find(v => v.file?.path === path)
			: undefined;
		let viewA = byPath(this.settings.filePathA);
		let viewB = byPath(this.settings.filePathB);
		if (!viewA || !viewB || viewA === viewB) {
			viewA = markdownViews[0];
			viewB = markdownViews[1];
		}
		
		// 獲取滾動容器（編輯模式與閱讀模式各有不同的捲動元素）
		const scrollDomA = this.getScrollDom(viewA);
		const scrollDomB = this.getScrollDom(viewB);

		if (!scrollDomA || !scrollDomB) return;

		// 創建滾動監聽器：只忽略插件自己設定捲動位置引發的回聲事件，
		// 使用者的快速連續捲動每一筆都即時同步，不再用時間鎖丟棄。
		const makeHandler = (
			sourceView: MarkdownView, sourceDom: HTMLElement,
			targetView: MarkdownView, targetDom: HTMLElement,
			sourceFile: 'A' | 'B', targetFile: 'A' | 'B'
		) => () => {
			const echo = this.lastProgrammatic;
			if (echo && echo.dom === sourceDom
				&& Math.abs(sourceDom.scrollTop - echo.top) < 2
				&& Date.now() - echo.at < 200) {
				return;
			}
			try {
				this.syncScroll(sourceView, sourceDom, targetView, targetDom, sourceFile, targetFile);
			} catch (e) {
				// 同步失敗不能留下鎖定狀態，下一次捲動仍可重試
			}
		};

		const onScrollA = makeHandler(viewA, scrollDomA, viewB, scrollDomB, 'A', 'B');
		const onScrollB = makeHandler(viewB, scrollDomB, viewA, scrollDomA, 'B', 'A');

		// 添加事件監聽器
		scrollDomA.addEventListener('scroll', onScrollA);
		scrollDomB.addEventListener('scroll', onScrollB);

		// 保存清理函數
		this.scrollListeners.push(() => {
			scrollDomA.removeEventListener('scroll', onScrollA);
			scrollDomB.removeEventListener('scroll', onScrollB);
		});
	}

	syncScroll(sourceView: MarkdownView, sourceScrollDom: HTMLElement, targetView: MarkdownView, targetScrollDom: HTMLElement, sourceFile: 'A' | 'B', targetFile: 'A' | 'B') {
		const sourceMax = sourceScrollDom.scrollHeight - sourceScrollDom.clientHeight;
		const targetMax = targetScrollDom.scrollHeight - targetScrollDom.clientHeight;
		if (sourceMax <= 0 || targetMax <= 0) return;

		const sourceStartLine = sourceFile === 'A' ? this.settings.startLineA : this.settings.startLineB;
		const targetStartLine = targetFile === 'A' ? this.settings.startLineA : this.settings.startLineB;

		const setTarget = (top: number) => {
			const clamped = Math.max(0, Math.min(top, targetMax));
			this.lastProgrammatic = { dom: targetScrollDom, top: clamped, at: Date.now() };
			targetScrollDom.scrollTop = clamped;
		};

		// 捲到最頂／最底時兩邊一起到頂／到底，
		// 避免錨點太接近文末、無法置頂時另一邊停在錨點不到底。
		if (sourceScrollDom.scrollTop <= 0) { setTarget(0); return; }
		if (sourceScrollDom.scrollTop >= sourceMax) { setTarget(targetMax); return; }

		if (this.settings.mode !== 'start-line') {
			const mapped = this.mapByHeadings(sourceView, sourceScrollDom, targetView, targetScrollDom, sourceMax, targetMax);
			if (mapped !== null) { setTarget(mapped); return; }
			// 沒有可用標題時退回比例同步
			setTarget((sourceScrollDom.scrollTop / sourceMax) * targetMax);
			return;
		}

		if (sourceStartLine <= 0 && targetStartLine <= 0) {
			setTarget((sourceScrollDom.scrollTop / sourceMax) * targetMax);
			return;
		}

		// 以兩邊起始行的實際像素位置為錨點，分段比例映射：
		// 起始行之前對齊文件開頭與錨點，之後對齊錨點與文件結尾。
		const sourceBaseRaw = this.getLineTop(sourceView, sourceScrollDom, sourceStartLine);
		const sourceBase = Math.min(sourceBaseRaw, sourceMax);
		const targetBase = Math.min(this.getLineTop(targetView, targetScrollDom, targetStartLine), targetMax);
		const top = sourceScrollDom.scrollTop;

		let targetTop: number;
		if (top <= sourceBase) {
			targetTop = sourceBase > 0 ? (top / sourceBase) * targetBase : targetBase;
		} else {
			const progress = (top - sourceBase) / Math.max(1, sourceMax - sourceBase);
			targetTop = targetBase + progress * (targetMax - targetBase);
		}

		// 錨點無法置頂（太接近文末）或錨點在開頭時，分段映射與到頂／到底
		// 之間會有落差；在最後／最初一個畫面高度內漸進混合到頂／到底，
		// 避免捲動 1px 造成另一邊大幅跳動。
		const blend = Math.min(sourceScrollDom.clientHeight, sourceMax / 2);
		if (blend > 0 && sourceBaseRaw > sourceMax && top > sourceMax - blend) {
			const p = (top - (sourceMax - blend)) / blend;
			targetTop = targetTop * (1 - p) + targetMax * p;
		} else if (blend > 0 && sourceBase <= 0 && targetBase > 0 && top < blend) {
			const p = top / blend;
			targetTop = targetTop * p;
		}
		setTarget(targetTop);
	}


	// 標題對齊模式：把兩邊標題當錨點分段映射。
	// heading-order 依順序配對；heading-text 依標題文字配對；
	// heading-auto 先用文字配對，配不到兩對以上時退回依順序。
	mapByHeadings(sourceView: MarkdownView, sourceScrollDom: HTMLElement, targetView: MarkdownView, targetScrollDom: HTMLElement, sourceMax: number, targetMax: number): number | null {
		// 配對表必須與捲動方向無關：以檔名順序決定正向，
		// 反向捲動時交換同一組錨點，避免兩邊標題順序不同時來回跳。
		const sourcePath = sourceView.file?.path || '';
		const targetPath = targetView.file?.path || '';
		const flipped = sourcePath > targetPath;
		const firstView = flipped ? targetView : sourceView;
		const secondView = flipped ? sourceView : targetView;
		const firstHeadings = this.getHeadings(firstView);
		const secondHeadings = this.getHeadings(secondView);
		if (firstHeadings.length === 0 || secondHeadings.length === 0) return null;

		const byOrder = () => {
			const pairs: Array<[number, number]> = [];
			const n = Math.min(firstHeadings.length, secondHeadings.length);
			for (let i = 0; i < n; i++) pairs.push([firstHeadings[i].line, secondHeadings[i].line]);
			return pairs;
		};
		const byText = () => {
			// 全域兩階段配對：先完整標題（層級＋正文）全部配完，
			// 再用編號鍵補齊未配對的，避免編號搶先配走完整標題的對象。
			const matchedFirst = new Set<number>();
			const matchedSecond = new Set<number>();
			const pairs: Array<[number, number]> = [];
			const pass = (keyFn: (h: { text: string; level: number }) => string | null) => {
				for (let fi = 0; fi < firstHeadings.length; fi++) {
					if (matchedFirst.has(fi)) continue;
					const fk = keyFn(firstHeadings[fi]);
					if (!fk) continue;
					for (let si = 0; si < secondHeadings.length; si++) {
						if (matchedSecond.has(si)) continue;
						if (keyFn(secondHeadings[si]) === fk) {
							pairs.push([firstHeadings[fi].line, secondHeadings[si].line]);
							matchedFirst.add(fi);
							matchedSecond.add(si);
							break;
						}
					}
				}
			};
			pass(h => this.headingKey(h.text, h.level));
			pass(h => this.headingNumKey(h.text, h.level));
			pairs.sort((a, b) => a[0] - b[0]);
			// 保序過濾：第二邊行號必須嚴格遞增，交叉的配對捨棄
			const monotonic: Array<[number, number]> = [];
			for (const p of pairs) {
				if (monotonic.length === 0 || p[1] > monotonic[monotonic.length - 1][1]) monotonic.push(p);
			}
			return monotonic;
		};

		let canonicalPairs: Array<[number, number]>;
		if (this.settings.mode === 'heading-order') canonicalPairs = byOrder();
		else if (this.settings.mode === 'heading-text') canonicalPairs = byText();
		else { canonicalPairs = byText(); if (canonicalPairs.length < 2) canonicalPairs = byOrder(); }
		if (canonicalPairs.length === 0) return null;
		const linePairs = flipped ? canonicalPairs.map(([a, b]) => [b, a] as [number, number]) : canonicalPairs;

		// 錨點像素座標，含開頭與結尾，兩側嚴格遞增；
		// 不可置頂的末端錨點（像素超過最大捲動量）直接排除，
		// 由最後一個可用錨點平滑映射到結尾，避免頁尾跳動。
		const anchors: Array<[number, number]> = [[0, 0]];
		for (const [sl, tl] of linePairs) {
			const sp = this.getLineTop(sourceView, sourceScrollDom, sl);
			const tp = this.getLineTop(targetView, targetScrollDom, tl);
			if (sp >= sourceMax || tp >= targetMax) continue;
			const last = anchors[anchors.length - 1];
			if (sp > last[0] && tp > last[1]) anchors.push([sp, tp]);
		}
		anchors.push([sourceMax, targetMax]);

		const top = sourceScrollDom.scrollTop;
		for (let i = 1; i < anchors.length; i++) {
			if (top <= anchors[i][0]) {
				const [x0, y0] = anchors[i - 1];
				const [x1, y1] = anchors[i];
				return x1 > x0 ? y0 + ((top - x0) / (x1 - x0)) * (y1 - y0) : y1;
			}
		}
		return targetMax;
	}

	// 標題配對鍵：先去掉編號前綴（一、／1.／第X章）與標點空白再比對；
	// 若標題只剩編號或正文完全不同但編號相同，退回用編號當鍵，
	// 例如「一、小說背景前提」與「一、末日的起因」可依「一」對齊。

	// 中文數字轉阿拉伯（支援一至九百九十九），無法解析回原字串
	cnNum(s: string): string {
		if (/^[0-9.]+$/.test(s)) return s;
		const digit: Record<string, number> = { '零': 0, '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
		if (/[零〇]/.test(s)) {
			// 逐位書寫（一〇一）與百位補零（一百零一）分開處理。
			if (/^[一二三四五六七八九][零〇一二三四五六七八九]{1,2}$/.test(s)) {
				return Array.from(s, ch => digit[ch]).join('');
			}
			if (!/^[一二三四五六七八九]百[零〇][一二三四五六七八九]$/.test(s)) return s;
		}
		let total = 0, current = 0;
		for (const ch of s) {
			if (digit[ch] !== undefined) current = digit[ch];
			else if (ch === '十') { total += (current || 1) * 10; current = 0; }
			else if (ch === '百') { total += (current || 1) * 100; current = 0; }
			else return s;
		}
		return String(total + current);
	}

	headingKey(text: string, level: number): string {
		const t = text.trim();
		const num = /^(?:第\s*([0-9零〇一二三四五六七八九十百]+)\s*[章節部篇]|([0-9]+(?:\.[0-9]+)+)|[（(]?([0-9零〇一二三四五六七八九十百]+)[）)]?\s*[、.．:：\-—])/.exec(t);
		const body = t.replace(/^(?:第\s*[0-9零〇一二三四五六七八九十百]+\s*[章節部篇]|[0-9]+(?:\.[0-9]+)+\s*|[（(]?[0-9零〇一二三四五六七八九十百]+[）)]?\s*[、.．:：\-—])\s*/, '')
			.replace(/[\s，。、；：！？「」『』（）()【】\[\]·・\-—_]/g, '');
		const rawNum = num ? (num[1] || num[2] || num[3] || '') : '';
		const normNum = rawNum.split('.').map(p => this.cnNum(p)).join('.');
		if (body) return `text:${level}:${normNum}:${body}`;
		return normNum ? `num:${level}:${normNum}` : `text:${level}:${t}`;
	}

	// 編號鍵（完整標題配不到時的第二順位）：層級＋完整編號，中阿數字等價
	headingNumKey(text: string, level: number): string | null {
		const t = text.trim();
		const num = /^(?:第\s*([0-9零〇一二三四五六七八九十百]+)\s*[章節部篇]|([0-9]+(?:\.[0-9]+)+)|[（(]?([0-9零〇一二三四五六七八九十百]+)[）)]?\s*[、.．:：\-—])/.exec(t);
		if (!num) return null;
		const rawNum = num[1] || num[2] || num[3] || '';
		const normNum = rawNum.split('.').map(p => this.cnNum(p)).join('.');
		return `num:${level}:${normNum}`;
	}

	getHeadings(view: MarkdownView): Array<{ line: number; text: string; level: number }> {
		try {
			const cache = (this.app as any).metadataCache?.getFileCache?.(view.file);
			if (cache?.headings?.length) {
				return cache.headings.map((h: any) => ({
					line: h.position.start.line,
					text: String(h.heading || '').trim(),
					level: h.level || 1
				}));
			}
		} catch (e) { /* 落到下方逐行解析 */ }
		const headings: Array<{ line: number; text: string; level: number }> = [];
		try {
			const count = view.editor.lineCount();
			for (let i = 0; i < count; i++) {
				const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(view.editor.getLine(i));
				if (m) headings.push({ line: i, text: m[2].trim(), level: m[1].length });
			}
		} catch (e) { /* 取不到就回空陣列，呼叫端退回比例同步 */ }
		return headings;
	}

	// 取得指定行在捲動容器中的實際像素位置（考量自動換行與字體大小）
	getLineTop(view: MarkdownView, scrollDom: HTMLElement, line: number): number {
		if (line <= 0) return 0;
		try {
			if (view.getMode() === 'preview') {
				const sections = this.getPreviewSections(view);
				if (sections) {
					let acc = 0;
					for (const s of sections) {
						if (s.lines > 0 && line < s.startLine + s.lines) {
							return acc + ((line - s.startLine) / s.lines) * s.height;
						}
						acc += s.height;
					}
					return acc;
				}
				const blocks = Array.from(view.containerEl.querySelectorAll<HTMLElement>('[data-line]'));
				let best: HTMLElement | null = null;
				let bestLine = -1;
				for (const el of blocks) {
					const l = parseInt(el.dataset.line || '-1', 10);
					if (l <= line && l > bestLine) {
						best = el;
						bestLine = l;
					}
				}
				if (best) {
					const rect = best.getBoundingClientRect();
					const domRect = scrollDom.getBoundingClientRect();
					// 已找到精準行位置就優先用它；取不到總行數時用行高估算剩餘行，
					// 不要讓例外落到整篇估算、更不要假定整篇只有一行。
					let perLine = 0;
					try {
						perLine = scrollDom.scrollHeight / Math.max(1, view.editor.lineCount());
					} catch (e) {
						perLine = parseFloat(getComputedStyle(scrollDom).lineHeight) || 20;
					}
					return rect.top - domRect.top + scrollDom.scrollTop + (line - bestLine) * perLine;
				}
			} else {
				const cm = (view.editor as any).cm;
				if (cm && typeof cm.lineBlockAt === 'function') {
					const offset = view.editor.posToOffset({ line, ch: 0 });
					const block = cm.lineBlockAt(offset);
					// lineBlockAt 的 top 以文件內容區為原點，捲動座標還包含上下 padding
					const paddingTop = parseFloat(getComputedStyle(cm.contentDOM).paddingTop) || 0;
					return block.top + paddingTop;
				}
			}
		} catch (e) {
			// 落到下方估算
		}
		try {
			const lineCount = Math.max(1, view.editor.lineCount());
			return (line / lineCount) * scrollDom.scrollHeight;
		} catch (e) {
			// 取不到總行數時用行高估算，不要假定整篇只有一行
			const lineHeight = parseFloat(getComputedStyle(scrollDom).lineHeight) || 20;
			return Math.min(scrollDom.scrollHeight, line * lineHeight);
		}
	}
	getMarkdownViews(): MarkdownView[] {
		const views: MarkdownView[] = [];

		this.app.workspace.iterateAllLeaves((leaf: WorkspaceLeaf) => {
			if (leaf.view instanceof MarkdownView) {
				views.push(leaf.view);
			}
		});

		// 只配對畫面上看得到的分頁：同一個窗格裡沒被選中的分頁
		// 也算一個 leaf，若照順序取前兩個，隱藏分頁會搶走配對，
		// 使用者捲看得到的兩邊反而沒反應（2026-12-26 使用者真機回報）。
		const visible = views.filter(v => this.isViewVisible(v));
		return visible.length >= 2 ? visible : views;
	}

	isViewVisible(view: MarkdownView): boolean {
		const el = view.containerEl as HTMLElement | undefined;
		if (!el || typeof el.getBoundingClientRect !== 'function') return true;
		const rect = el.getBoundingClientRect();
		return rect.width > 0 && rect.height > 0;
	}

	getScrollDom(view: MarkdownView): HTMLElement | null {
		if (view.getMode() === 'preview') {
			return view.containerEl.querySelector('.markdown-preview-view');
		}
		const cm = (view.editor as any).cm;
		if (!cm) return null;
		return cm.scrollDOM || cm.dom.querySelector('.cm-scroller');
	}

	cleanupScrollListeners() {
		this.scrollListeners.forEach(cleanup => cleanup());
		this.scrollListeners = [];
	}
}

class SyncScrollSettingTab extends PluginSettingTab {
	plugin: SyncScrollPlugin;

	constructor(app: App, plugin: SyncScrollPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const {containerEl} = this;

		containerEl.empty();

		new Setting(containerEl).setName('同步滾動設置').setHeading();

		new Setting(containerEl)
			.setName('啟用同步滾動')
			.setDesc('開啟或關閉兩個文件之間的同步滾動')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.enabled)
				.onChange(async (value) => {
					this.plugin.settings.enabled = value;
					await this.plugin.saveSettings();
					
					if (value) {
						this.plugin.setupSyncScroll();
					} else {
						this.plugin.cleanupScrollListeners();
					}
				}));


		new Setting(containerEl)
			.setName('同步模式')
			.setDesc('起始行：依標記的起始行對齊（未標記時比例同步）。標題對齊：依兩份文件的標題結構對齊，可選依順序、依文字或自動。')
			.addDropdown(dropdown => dropdown
				.addOption('start-line', '起始行對齊')
				.addOption('heading-order', '標題對齊（依順序）')
				.addOption('heading-text', '標題對齊（依文字）')
				.addOption('heading-auto', '標題對齊（自動）')
				.setValue(this.plugin.settings.mode)
				.onChange(async (value) => {
					this.plugin.settings.mode = value as SyncScrollSettings['mode'];
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('文件A起始行')
			.setDesc('文件A的同步起始行號（從1開始，1表示從文件開頭同步）')
			.addText(text => text
				.setPlaceholder('1')
				.setValue((this.plugin.settings.startLineA + 1).toString())
				.onChange(async (value) => {
					const lineNumber = parseInt(value) || 1;
					this.plugin.settings.startLineA = Math.max(0, lineNumber - 1);
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName('文件B起始行')
			.setDesc('文件B的同步起始行號（從1開始，1表示從文件開頭同步）')
			.addText(text => text
				.setPlaceholder('1')
				.setValue((this.plugin.settings.startLineB + 1).toString())
				.onChange(async (value) => {
					const lineNumber = parseInt(value) || 1;
					this.plugin.settings.startLineB = Math.max(0, lineNumber - 1);
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl).setName('使用說明').setHeading();
		
		const instructions = containerEl.createDiv();
		const addSection = (title: string, items: string[]) => {
			instructions.createEl('p').createEl('strong', {text: title});
			const ul = instructions.createEl('ul');
			items.forEach(item => ul.createEl('li', {text: item}));
		};
		addSection('基本使用：', ['1. 開啟兩個文件的分屏視圖','2. 使用命令面板或點擊狀態欄切換同步滾動','3. 在任一文件中滾動，另一文件會自動同步']);
		addSection('起始行同步：', ['1. 在文件A中將光標移到想要的起始行','2. 執行「設定文件A起始行」命令','3. 在文件B中將光標移到想要的起始行','4. 執行「設定文件B起始行」命令','5. 現在滾動會從設定的起始行開始同步']);
	}
}

