/**
 * A made-up canvas (白板) as large as the largest Kushi is to stay smooth
 * on (a file of over 226 KB), with a note for each card: for tests, the performance gate and
 * `?fake-vault=ready`. All of it comes from a fixed seed, so it is the same
 * everywhere.
 */

/** Where its notes are, in a folder for each group some way down. */
export const BIG_CANVAS_FOLDER = "大白板";

/** Where to put the canvas itself, so that it is found beside them. */
export const BIG_CANVAS_PATH = `${BIG_CANVAS_FOLDER}/大白板.canvas`;

export type BigCanvas = {
  /** The text of the `.canvas` file. */
  readonly text: string;
  readonly notes: readonly { readonly path: string; readonly text: string }[];
};

/** Each group: its name, how many cards it has, its colour, and what its notes are about. */
const GROUPS: readonly (readonly [name: string, cards: number, color: string, words: string])[] = [
  ["散步與城市", 175, "4", "巷弄 騎樓 河堤 天橋 轉角 市場 公園 路口 門牌 招牌"],
  ["咖啡", 168, "2", "淺焙 手沖 濾杯 水溫 磨豆 酸味 豆單 吧台 杯子 香氣"],
  ["寫作", 140, "5", "開頭 標題 草稿 改稿 段落 比喻 讀者 結尾 節奏 刪字"],
  ["記憶", 99, "6", "氣味 照片 地圖 童年 遺忘 日記 名字 旋律 季節 重複"],
  ["工具", 89, "3", "鉛筆 清單 索引 卡片 書桌 抽屜 剪刀 尺規 筆記本 夾子"],
  ["攝影", 86, "1", "光線 底片 構圖 快門 影子 顆粒 暗房 鏡頭 留白 反光"],
  ["對話", 72, "5", "提問 沉默 語氣 誤解 傾聽 道歉 邀請 翻譯 玩笑 停頓"],
  ["旅行", 66, "4", "車站 旅館 早餐 行李 渡輪 山路 車票 雨天 迷路 明信片"],
  ["音樂", 60, "6", "低音 和弦 錄音 現場 節拍 休止 合唱 舊歌 耳機 即興"],
  ["料理", 57, "2", "高湯 火候 鹽 刀工 發酵 米飯 餐桌 食譜 剩菜 香料"],
  ["時間", 53, "3", "早晨 期限 等待 習慣 週末 節氣 空檔 午睡 拖延 倒數"],
  ["植物", 52, "4", "苔蘚 盆栽 落葉 根 種子 修剪 樹蔭 花期 藤蔓 土壤"],
  ["閱讀", 32, "1", "書店 註解 重讀 目錄 封面 書架 借書 譯本 詩集 頁碼"],
  ["身體", 26, "5", "呼吸 姿勢 睡眠 手感 疲倦 平衡 步伐 伸展 視線 體溫"],
  ["設計", 24, "#7b1fa2", "留白 網格 字距 按鈕 對齊 顏色 邊界 層次 材質 比例"],
  ["天氣", 19, "6", "薄霧 陣雨 季風 晴天 雲 濕度 颱風 初雪 夕陽 寒流"],
];

const TITLES = [
  "{a}決定了第一印象",
  "{a}是一種慢下來的方法",
  "為什麼{a}讓人安心",
  "{a}與{b}的關係",
  "從{a}開始",
  "{a}不是裝飾",
  "沒有{a}的時候",
  "{a}留下的線索",
  "把{a}當成提醒",
  "{a}需要練習",
  "{a}和記得的事",
  "重新看待{a}",
  "{a}的邊界在哪裡",
  "{a}會改變{b}",
  "{a}的三種用法",
  "先有{a}，才有{b}",
  "{a}總是比想像中重要",
  "關於{a}的一個誤會",
];

const SENTENCES = [
  "一開始只是順手記下來，後來發現它和**很多事情**有關。",
  "同樣的東西放在不同的位置，看起來就不一樣。",
  "慢一點，才看得到原本忽略的部分。",
  "重要的不是數量，而是彼此之間的==距離==。",
  "下次遇到類似的情況，可以先停下來看一看。",
  "這和[[每日筆記|上週想到的事情]]剛好相反，值得放在一起比較。",
  "有些細節只有重複很多次之後才會浮現。",
  "它像一個入口，走進去之後才知道通往哪裡。",
  "如果拿掉它，剩下的部分還成立嗎？",
  "別人的做法不一定適合，但可以借用其中一小步。",
];

const EDGES = 210;

const CARD = 400;
/** From one card to the next, before each is moved a little. */
const CELL = 500;
const PADDING = 80;
const BETWEEN_GROUPS = 6000;
const BETWEEN_ROWS = 7000;
const [LEFT, TOP, RIGHT] = [-22_000, -19_000, 27_000];

/** As long as the ids Obsidian gives, which are much of what such a file is. */
const cardId = (number: number): string => `card-${String(number).padStart(11, "0")}`;

type Placed = { readonly id: string; readonly column: number; readonly row: number };

/** The numbers from 0 to 1 a seed gives, one after another (Park and Miller's generator). */
const numbersFrom = (seed: number) => {
  let last = seed;
  return (): number => {
    last = (last * 16_807) % 2_147_483_647;
    return last / 2_147_483_647;
  };
};

/** The canvas and its notes, made anew at each call, which takes about 15 ms: only what shows it asks for it. */
export const bigCanvas = (): BigCanvas => {
  const random = numbersFrom(7);
  const oneOf = (items: readonly string[]): string =>
    items[Math.floor(random() * items.length)] ?? "";
  const paragraph = () =>
    Array.from({ length: 2 + Math.floor(random() * 2) }, () => oneOf(SENTENCES)).join("");
  const body = (words: readonly string[]): string => {
    const list = Array.from({ length: 3 }, () => `- ${oneOf(words)}：${oneOf(SENTENCES)}`);
    return [
      paragraph(),
      ...(random() < 0.3 ? [`## 再想一次${oneOf(words)}`] : []),
      paragraph(),
      ...(random() < 0.4 ? [list.join("\n")] : [paragraph()]),
      ...(random() < 0.2 ? [`> ${oneOf(SENTENCES)}`] : []),
    ].join("\n\n");
  };

  const groups: object[] = [];
  const cards: object[] = [];
  const notes: { path: string; text: string }[] = [];
  /** Between each card and the one right of it, or else the one below it. */
  const neighbours: object[] = [];
  let [x, y, rowHeight] = [LEFT, TOP, 0];
  for (const [name, count, color, spoken] of GROUPS) {
    const words = spoken.split(" ");
    const columns = Math.ceil(Math.sqrt(count * 1.4));
    if (x > LEFT && x + columns * CELL > RIGHT) {
      x = LEFT;
      y += rowHeight + BETWEEN_ROWS;
      rowHeight = 0;
    }
    const titles = new Set<string>();
    const placed: Placed[] = [];
    let cell = -1;
    while (placed.length < count) {
      cell += 1;
      // Some places stay empty, as on a canvas laid out by hand.
      if (random() >= 0.7) continue;
      const a = oneOf(words);
      const b = words[(words.indexOf(a) + 1 + Math.floor(random() * (words.length - 1))) % 10] ?? a;
      const written = oneOf(TITLES).replace("{a}", a).replace("{b}", b);
      const title = titles.has(written) ? `${written}（${placed.length}）` : written;
      titles.add(title);
      const path = `${BIG_CANVAS_FOLDER}/依主題分類/${name}/${title}.md`;
      const [column, row] = [cell % columns, Math.floor(cell / columns)];
      const card = { id: cardId(notes.length + 1), column, row };
      const near = (at: number) => at * CELL + PADDING + Math.round((random() - 0.5) * 50);
      notes.push({ path, text: `${body(words)}\n` });
      placed.push(card);
      cards.push({
        id: card.id,
        type: "file",
        file: path,
        x: x + near(column),
        y: y + near(row),
        width: CARD,
        height: CARD,
      });
    }
    for (const { id, column, row } of placed) {
      const right = placed.find((other) => other.row === row && other.column === column + 1);
      const below = placed.find((other) => other.column === column && other.row === row + 1);
      const [to, fromSide, toSide] =
        right === undefined ? [below, "bottom", "top"] : [right, "right", "left"];
      if (to !== undefined) {
        neighbours.push({ id: `${id}-${to.id}`, fromNode: id, fromSide, toNode: to.id, toSide });
      }
    }
    const width = columns * CELL + PADDING;
    const height = (Math.floor(cell / columns) + 1) * CELL + PADDING;
    groups.push({ id: `group-${name}`, type: "group", label: name, color, x, y, width, height });
    x += width + BETWEEN_GROUPS;
    rowHeight = Math.max(rowHeight, height);
  }
  // As many as there are to be, from all over it.
  const every = neighbours.length / EDGES;
  const edges = Array.from({ length: EDGES }, (_, index) => neighbours[Math.floor(index * every)]);
  const listed = (items: readonly unknown[]) =>
    items.map((item) => `\n\t\t${JSON.stringify(item)}`).join(",");
  // A line for each, as Obsidian writes it.
  const text = `{\n\t"nodes":[${listed([...groups, ...cards])}\n\t],\n\t"edges":[${listed(edges)}\n\t]\n}`;
  return { text, notes };
};
