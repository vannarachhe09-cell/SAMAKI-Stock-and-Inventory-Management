export interface PdfTableColumn {
  header: string;
  width: number; // Sum across columns scaled to 720 for Landscape Letter
  align?: 'left' | 'right' | 'center';
}

export interface PdfSummaryItem {
  label: string;
  value: string;
  sublabel?: string;
  accentColor?: 'green' | 'blue' | 'amber' | 'red' | 'teal';
  trendDirection?: 'up' | 'down' | 'flat';
  trendGood?: boolean;
}

export interface PdfMovementPoint {
  date: string;
  inUnits: number;
  outUnits: number;
}

export interface PdfCategoryValue {
  category: string;
  count: number;
  valueFormatted: string;
  pct: number;
}

export interface PdfValueTrendPoint {
  label: string;
  dollars: number;
  compactLabel: string;
}

export interface PdfDashboardData {
  movementTimeline: PdfMovementPoint[];
  stockHealth: {
    inStock: number;
    lowStock: number;
    outOfStock: number;
    total: number;
  };
  categories: PdfCategoryValue[];
  totalValueFormatted?: string;
  valueTrend?: PdfValueTrendPoint[];
}

export interface PdfFooterRow {
  label: string;
  labelColSpan: number;
  cells: { colIndex: number; text: string; align?: 'left' | 'right' | 'center' }[];
}

export interface PdfReportOptions {
  filename: string;
  title: string;
  subtitle: string;
  generatedAt: string;
  summaryItems: PdfSummaryItem[];
  dashboard?: PdfDashboardData;
  columns: PdfTableColumn[];
  rows: (string | number)[][];
  footerRow?: PdfFooterRow;
  emptyMessage?: string;
}

function sanitizePdfText(input: string | number): string {
  return String(input)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfLiteral(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fitTextToWidth(text: string, maxWidthPt: number, fontSize: number): string {
  const clean = sanitizePdfText(text);
  const avgCharWidth = fontSize * 0.53;
  const maxChars = Math.max(3, Math.floor(maxWidthPt / avgCharWidth));
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 3))}...`;
}

function estimateTextWidth(text: string, fontSize: number): number {
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ('ijlI.,:;|! '.includes(ch)) {
      width += fontSize * 0.28;
    } else if ('mwMW@%'.includes(ch)) {
      width += fontSize * 0.82;
    } else if (ch >= 'A' && ch <= 'Z') {
      width += fontSize * 0.65;
    } else {
      width += fontSize * 0.53;
    }
  }
  return width;
}

type Rgb = [number, number, number];

function drawText(
  ops: string[],
  text: string,
  x: number,
  y: number,
  font: 'F1' | 'F2',
  size: number,
  rgb: Rgb
) {
  const safe = escapePdfLiteral(sanitizePdfText(text));
  ops.push(
    `BT /${font} ${size} Tf ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${safe}) Tj ET`
  );
}

function drawRect(
  ops: string[],
  x: number,
  y: number,
  w: number,
  h: number,
  fillRgb?: Rgb,
  strokeRgb?: Rgb,
  lineWidth = 0.6
) {
  if (fillRgb && strokeRgb) {
    ops.push(
      `${lineWidth} w ${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B`
    );
  } else if (fillRgb) {
    ops.push(
      `${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`
    );
  } else if (strokeRgb) {
    ops.push(
      `${lineWidth} w ${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`
    );
  }
}

function drawLine(
  ops: string[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rgb: Rgb,
  lineWidth = 0.5
) {
  ops.push(
    `${lineWidth} w ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
  );
}

function drawPolyline(
  ops: string[],
  points: { x: number; y: number }[],
  rgb: Rgb,
  lineWidth = 1.6
) {
  if (points.length < 2) return;
  const cmds = points.map((pt, i) =>
    `${pt.x.toFixed(2)} ${pt.y.toFixed(2)} ${i === 0 ? 'm' : 'l'}`
  );
  ops.push(
    `${lineWidth} w 1 J 1 j ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${cmds.join(' ')} S`
  );
}

function drawCircle(
  ops: string[],
  cx: number,
  cy: number,
  r: number,
  fillRgb: Rgb,
  strokeRgb?: Rgb,
  lineWidth = 1.1
) {
  const steps = 24;
  const cmds: string[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const px = cx + r * Math.cos(a);
    const py = cy + r * Math.sin(a);
    cmds.push(`${px.toFixed(2)} ${py.toFixed(2)} ${i === 0 ? 'm' : 'l'}`);
  }
  if (strokeRgb) {
    ops.push(
      `${lineWidth} w ${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG ${cmds.join(' ')} h B`
    );
  } else {
    ops.push(
      `${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ${cmds.join(' ')} h f`
    );
  }
}

function drawDonutSector(
  ops: string[],
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
  fillRgb: Rgb,
  strokeRgb: Rgb
) {
  const sweep = endAngle - startAngle;
  const steps = Math.max(8, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * 64));
  const cmds: string[] = [];

  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (i / steps) * sweep;
    const px = cx + outerR * Math.cos(a);
    const py = cy + outerR * Math.sin(a);
    cmds.push(`${px.toFixed(2)} ${py.toFixed(2)} ${i === 0 ? 'm' : 'l'}`);
  }
  for (let i = steps; i >= 0; i--) {
    const a = startAngle + (i / steps) * sweep;
    const px = cx + innerR * Math.cos(a);
    const py = cy + innerR * Math.sin(a);
    cmds.push(`${px.toFixed(2)} ${py.toFixed(2)} l`);
  }

  ops.push(
    `1.0 w ${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG ${cmds.join(' ')} h B`
  );
}

const BRAND_TEAL: Rgb = [22 / 255, 66 / 255, 77 / 255]; // #16424d
const TEAL: Rgb = [22 / 255, 141 / 255, 134 / 255]; // #168d86
const CORAL: Rgb = [255 / 255, 90 / 255, 82 / 255]; // #ff5a52
const TREND_LINE: Rgb = [22 / 255, 59 / 255, 105 / 255]; // #163b69
const TREND_DOT: Rgb = [75 / 255, 123 / 255, 195 / 255]; // #4b7bc3
const DARK_TEXT: Rgb = [15 / 255, 37 / 255, 55 / 255]; // #0f2537
const MUTED_TEXT: Rgb = [100 / 255, 116 / 255, 139 / 255];
const FOOTER_BG: Rgb = [243 / 255, 247 / 255, 250 / 255]; // #f3f7fa
const ROW_ALT_BG: Rgb = [250 / 255, 252 / 255, 254 / 255];
const BORDER: Rgb = [220 / 255, 230 / 255, 236 / 255];
const GRID_LINE: Rgb = [226 / 255, 234 / 255, 240 / 255];
const AXIS_LINE: Rgb = [203 / 255, 213 / 255, 225 / 255];
const WHITE: Rgb = [1, 1, 1];

const GREEN_TEXT: Rgb = [46 / 255, 125 / 255, 50 / 255];
const RED_TEXT: Rgb = [185 / 255, 28 / 255, 28 / 255];

const DONUT_PALETTE: Rgb[] = [
  [17 / 255, 75 / 255, 139 / 255], // #114b8b
  [63 / 255, 150 / 255, 56 / 255], // #3f9638
  [229 / 255, 166 / 255, 15 / 255], // #e5a60f
  [152 / 255, 99 / 255, 164 / 255], // #9863a4
  [8 / 255, 145 / 255, 145 / 255], // #089191
];

const KPI_BORDER_COLORS: Record<NonNullable<PdfSummaryItem['accentColor']>, Rgb> = {
  green: [180 / 255, 219 / 255, 189 / 255],
  blue: [182 / 255, 205 / 255, 227 / 255],
  amber: [242 / 255, 220 / 255, 142 / 255],
  red: [231 / 255, 184 / 255, 191 / 255],
  teal: [168 / 255, 216 / 255, 210 / 255],
};

const KPI_ACCENT_BARS: Record<NonNullable<PdfSummaryItem['accentColor']>, Rgb> = {
  green: [63 / 255, 150 / 255, 56 / 255],
  blue: [30 / 255, 75 / 255, 122 / 255],
  amber: [234 / 255, 179 / 255, 8 / 255],
  red: [166 / 255, 58 / 255, 58 / 255],
  teal: [22 / 255, 141 / 255, 134 / 255],
};

function getStatusBadgeColors(
  val: string
): { bg: Rgb; text: Rgb; border: Rgb } | null {
  if (val === 'In Stock' || val === 'Valid') {
    return {
      bg: [220 / 255, 252 / 255, 231 / 255],
      text: [21 / 255, 128 / 255, 61 / 255],
      border: [187 / 255, 247 / 255, 208 / 255],
    };
  }
  if (val === 'Low Stock' || val === 'Expiring Soon' || val === 'Tracking Blank') {
    return {
      bg: [254 / 255, 240 / 255, 199 / 255],
      text: [181 / 255, 71 / 255, 8 / 255],
      border: [254 / 255, 223 / 255, 137 / 255],
    };
  }
  if (val === 'Out of Stock' || val.startsWith('Expired') || val === 'Stock Out') {
    return {
      bg: [254 / 255, 228 / 255, 226 / 255],
      text: [180 / 255, 35 / 255, 24 / 255],
      border: [254 / 255, 205 / 255, 202 / 255],
    };
  }
  if (val === 'Stock In') {
    return {
      bg: [224 / 255, 245 / 255, 242 / 255],
      text: [15 / 255, 110 / 255, 103 / 255],
      border: [180 / 255, 232 / 255, 226 / 255],
    };
  }
  return null;
}

function formatTrendCompact(dollars: number, isAxisZero = false): string {
  if (dollars <= 0) {
    return isAxisZero ? '0' : '$0';
  }
  if (dollars >= 1_000_000) {
    const m = dollars / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (dollars >= 10_000) {
    return `${Math.round(dollars / 1_000)}K`;
  }
  if (dollars >= 1_000) {
    const k = dollars / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return `$${dollars.toLocaleString()}`;
}

export function buildPdfBytes(options: PdfReportOptions): Uint8Array {
  const PAGE_W = 792; // Landscape Letter
  const PAGE_H = 612;
  const MARGIN_X = 36;
  const CONTENT_W = PAGE_W - MARGIN_X * 2; // 720
  const BOTTOM_MARGIN = 44;

  const rawTotalWidth =
    options.columns.reduce((sum, c) => sum + c.width, 0) || 1;
  const scale = CONTENT_W / rawTotalWidth;
  const columns = options.columns.map((c) => ({
    ...c,
    width: c.width * scale,
  }));

  const pagesOps: string[][] = [];
  let ops: string[] = [];
  let cursorY = PAGE_H - 34;

  const drawContinuationHeader = (continued: boolean) => {
    drawText(
      ops,
      `SAMAKI Medical Lab Stock and Inventory Management  |  ${options.title}${continued ? ' (Continued)' : ''}`,
      MARGIN_X,
      cursorY - 12,
      'F2',
      10,
      BRAND_TEAL
    );
    drawLine(
      ops,
      MARGIN_X,
      cursorY - 18,
      MARGIN_X + CONTENT_W,
      cursorY - 18,
      TEAL,
      1.2
    );
    cursorY -= 26;
  };

  const drawTableHeader = (yTop: number): number => {
    const headerH = 24;
    drawRect(ops, MARGIN_X, yTop - headerH, CONTENT_W, headerH, BRAND_TEAL);

    let x = MARGIN_X;
    for (const col of columns) {
      const pad = 6;
      const fitted = fitTextToWidth(col.header, col.width - pad * 2, 8.2);
      const w = estimateTextWidth(fitted, 8.2);
      const textX =
        col.align === 'right'
          ? x + col.width - pad - w
          : col.align === 'center'
          ? x + (col.width - w) / 2
          : x + pad;
      drawText(ops, fitted, textX, yTop - 15.5, 'F2', 8.2, WHITE);
      x += col.width;
    }
    return yTop - headerH;
  };

  // --- Page 1 Banner ---
  const bannerH = 50;
  drawRect(ops, MARGIN_X, cursorY - bannerH, CONTENT_W, bannerH, BRAND_TEAL);
  drawRect(ops, MARGIN_X, cursorY - bannerH - 2.5, CONTENT_W, 2.5, TEAL);
  drawText(
    ops,
    `SAMAKI Medical Lab Stock and Inventory Management  |  ${options.title}`,
    MARGIN_X + 14,
    cursorY - 22,
    'F2',
    13.5,
    WHITE
  );
  drawText(
    ops,
    options.subtitle,
    MARGIN_X + 14,
    cursorY - 38,
    'F1',
    8.5,
    [0.84, 0.92, 0.95]
  );
  const genLabel = `Generated: ${options.generatedAt}`;
  const genWidth = estimateTextWidth(genLabel, 8.5);
  drawText(
    ops,
    genLabel,
    MARGIN_X + CONTENT_W - 14 - genWidth,
    cursorY - 22,
    'F1',
    8.5,
    [0.84, 0.92, 0.95]
  );

  cursorY -= bannerH + 14;

  // --- Summary KPI Cards (5-card row matching Reports & Exports) ---
  if (options.summaryItems.length > 0) {
    const gap = 8;
    const count = options.summaryItems.length;
    const cardW = (CONTENT_W - gap * (count - 1)) / count;
    const cardH = 48;

    options.summaryItems.forEach((item, idx) => {
      const cx = MARGIN_X + idx * (cardW + gap);
      const borderRgb = item.accentColor
        ? KPI_BORDER_COLORS[item.accentColor]
        : BORDER;
      const barRgb = item.accentColor
        ? KPI_ACCENT_BARS[item.accentColor]
        : BRAND_TEAL;

      drawRect(ops, cx, cursorY - cardH, cardW, cardH, WHITE, borderRgb, 0.9);
      drawRect(ops, cx + 0.5, cursorY - 3, cardW - 1, 2.5, barRgb);

      drawText(
        ops,
        fitTextToWidth(item.label.toUpperCase(), cardW - 14, 7),
        cx + 8,
        cursorY - 14,
        'F2',
        7,
        DARK_TEXT
      );
      drawText(
        ops,
        fitTextToWidth(item.value, cardW - 14, 11.5),
        cx + 8,
        cursorY - 28,
        'F2',
        11.5,
        DARK_TEXT
      );
      if (item.sublabel) {
        const subRgb =
          item.trendDirection === 'flat' || item.trendGood === undefined
            ? MUTED_TEXT
            : item.trendGood
            ? GREEN_TEXT
            : RED_TEXT;
        drawText(
          ops,
          fitTextToWidth(item.sublabel, cardW - 14, 7),
          cx + 8,
          cursorY - 41,
          'F1',
          7,
          subRgb
        );
      }
    });

    cursorY -= cardH + 12;
  }

  // --- 3-Chart Analytics Row (Inventory Value by Category, Stock Movement Dashboard, Inventory Value Trend) ---
  if (options.dashboard) {
    const dashH = 148;
    const gap = 10;
    const col1W = 198;
    const col2W = 216;
    const col3W = CONTENT_W - col1W - col2W - gap * 2; // 286
    const col1X = MARGIN_X;
    const col2X = col1X + col1W + gap;
    const col3X = col2X + col2W + gap;
    const cardBottom = cursorY - dashH;

    // 1. INVENTORY VALUE BY CATEGORY Donut Card
    drawRect(ops, col1X, cardBottom, col1W, dashH, WHITE, BORDER, 0.8);
    const donutTitle = 'INVENTORY VALUE BY CATEGORY';
    drawText(
      ops,
      donutTitle,
      col1X + (col1W - estimateTextWidth(donutTitle, 7.8)) / 2,
      cursorY - 14,
      'F2',
      7.8,
      DARK_TEXT
    );

    const sortedCats = [...options.dashboard.categories].sort(
      (a, b) => b.pct - a.pct || a.category.localeCompare(b.category)
    );
    const groupedCats =
      sortedCats.length <= 5
        ? sortedCats
        : [
            ...sortedCats.slice(0, 4),
            {
              category: 'Others',
              count: sortedCats.slice(4).reduce((s, c) => s + c.count, 0),
              valueFormatted: '',
              pct: sortedCats.slice(4).reduce((s, c) => s + c.pct, 0),
            },
          ];

    const positiveCats = groupedCats
      .map((cat, idx) => ({
        ...cat,
        color: DONUT_PALETTE[idx % DONUT_PALETTE.length],
      }))
      .filter((c) => c.pct > 0);

    if (groupedCats.length === 0) {
      drawText(
        ops,
        'No inventory valuation data',
        col1X + 42,
        cardBottom + dashH / 2,
        'F1',
        8,
        MUTED_TEXT
      );
    } else {
      const donutCx = col1X + 52;
      const donutCy = cardBottom + 78;
      const outerR = 38;
      const innerR = 17.5;
      const labelR = (outerR + innerR) / 2;

      if (positiveCats.length === 0) {
        drawDonutSector(
          ops,
          donutCx,
          donutCy,
          outerR,
          innerR,
          0,
          Math.PI * 2,
          BORDER,
          WHITE
        );
      } else {
        let angleCursor = Math.PI / 2; // 12 o'clock clockwise (decreasing angle in PDF coords)
        positiveCats.forEach((slice) => {
          const frac = Math.max(0, Math.min(1, slice.pct / 100));
          const sweep = frac * Math.PI * 2;
          const startA = angleCursor;
          const endA = angleCursor - sweep;
          const midA = (startA + endA) / 2;
          angleCursor = endA;

          drawDonutSector(
            ops,
            donutCx,
            donutCy,
            outerR,
            innerR,
            endA,
            startA,
            slice.color,
            WHITE
          );

          if (frac >= 0.06) {
            const pctText = `${Math.round(slice.pct)}%`;
            const tw = estimateTextWidth(pctText, 6.5);
            drawText(
              ops,
              pctText,
              donutCx + labelR * Math.cos(midA) - tw / 2,
              donutCy + labelR * Math.sin(midA) - 2.3,
              'F2',
              6.5,
              WHITE
            );
          }
        });
      }

      // Legend on right side of donut (includes $0 / 0% categories like Rapid Test)
      const legendX = col1X + 100;
      let legendY = donutCy + (groupedCats.length * 13) / 2 - 6;
      groupedCats.forEach((slice, idx) => {
        const color = DONUT_PALETTE[idx % DONUT_PALETTE.length];
        drawRect(ops, legendX, legendY - 1, 6, 6, color);
        drawText(
          ops,
          fitTextToWidth(slice.category, col1W - 114, 7),
          legendX + 9,
          legendY,
          'F1',
          7,
          DARK_TEXT
        );
        legendY -= 13;
      });
    }

    drawLine(
      ops,
      col1X + 12,
      cardBottom + 22,
      col1X + col1W - 12,
      cardBottom + 22,
      GRID_LINE,
      0.5
    );
    const totalValStr = `Total Value: ${options.dashboard.totalValueFormatted ?? '$0.00'}`;
    drawText(
      ops,
      totalValStr,
      col1X + (col1W - estimateTextWidth(totalValStr, 8)) / 2,
      cardBottom + 9,
      'F2',
      8,
      DARK_TEXT
    );

    // 2. STOCK MOVEMENT DASHBOARD Card
    drawRect(ops, col2X, cardBottom, col2W, dashH, WHITE, BORDER, 0.8);
    drawText(
      ops,
      'Stock Movement Dashboard',
      col2X + 10,
      cursorY - 14,
      'F2',
      8.2,
      DARK_TEXT
    );
    drawText(
      ops,
      'Stock In vs Stock Out units',
      col2X + 10,
      cursorY - 24,
      'F1',
      6.8,
      MUTED_TEXT
    );

    drawRect(ops, col2X + col2W - 88, cursorY - 15, 6, 6, TEAL);
    drawText(ops, 'In', col2X + col2W - 80, cursorY - 14, 'F1', 6.8, MUTED_TEXT);
    drawRect(ops, col2X + col2W - 56, cursorY - 15, 6, 6, CORAL);
    drawText(ops, 'Out', col2X + col2W - 48, cursorY - 14, 'F1', 6.8, MUTED_TEXT);

    const timeline = options.dashboard.movementTimeline.slice(-6);
    const movLeft = col2X + 26;
    const movRight = col2X + col2W - 10;
    const movW = movRight - movLeft;
    const movBottom = cardBottom + 22;
    const movTop = cursorY - 40;
    const movH = movTop - movBottom;

    if (timeline.length === 0) {
      drawText(
        ops,
        'No movements in selected dates',
        col2X + 44,
        cardBottom + dashH / 2 - 4,
        'F1',
        7.5,
        MUTED_TEXT
      );
    } else {
      const rawMax = Math.max(
        1,
        ...timeline.map((d) => Math.max(d.inUnits, d.outUnits))
      );
      const niceSteps = [2, 4, 5, 10, 20, 25, 40, 50, 100, 200, 250, 500, 1000];
      const targetMax = Math.max(10, Math.ceil(rawMax * 1.15));
      const halfStep =
        niceSteps.find((s) => s * 2 >= targetMax) ?? Math.ceil(targetMax / 2);
      const yMax = halfStep * 2;

      [0, halfStep, yMax].forEach((tick, idx) => {
        const y = movBottom + (idx / 2) * movH;
        const lbl = String(tick);
        drawText(
          ops,
          lbl,
          movLeft - 5 - estimateTextWidth(lbl, 6.8),
          y - 2.2,
          'F1',
          6.8,
          MUTED_TEXT
        );
        drawLine(ops, movLeft, y, movRight, y, GRID_LINE, 0.5);
      });

      const slotW = movW / timeline.length;
      const barW = Math.min(11, Math.max(4.5, (slotW - 8) / 2));

      timeline.forEach((pt, idx) => {
        const cx = movLeft + idx * slotW + slotW / 2;
        const inH =
          pt.inUnits > 0 ? Math.max(3, (pt.inUnits / yMax) * movH) : 2;
        const outH =
          pt.outUnits > 0 ? Math.max(3, (pt.outUnits / yMax) * movH) : 2;

        drawRect(ops, cx - barW - 1, movBottom, barW, inH, TEAL);
        drawRect(ops, cx + 1, movBottom, barW, outH, CORAL);

        if (pt.inUnits > 0) {
          const lbl = String(pt.inUnits);
          drawText(
            ops,
            lbl,
            cx - barW - 1 + (barW - estimateTextWidth(lbl, 6.5)) / 2,
            movBottom + inH + 2.5,
            'F2',
            6.5,
            TEAL
          );
        }
        if (pt.outUnits > 0) {
          const lbl = String(pt.outUnits);
          drawText(
            ops,
            lbl,
            cx + 1 + (barW - estimateTextWidth(lbl, 6.5)) / 2,
            movBottom + outH + 2.5,
            'F2',
            6.5,
            CORAL
          );
        }

        const dateLbl = pt.date.slice(5);
        drawText(
          ops,
          dateLbl,
          cx - estimateTextWidth(dateLbl, 6.8) / 2,
          movBottom - 11,
          'F1',
          6.8,
          MUTED_TEXT
        );
      });
    }

    // 3. INVENTORY VALUE TREND Line Card
    drawRect(ops, col3X, cardBottom, col3W, dashH, WHITE, BORDER, 0.8);
    drawText(
      ops,
      'INVENTORY VALUE TREND',
      col3X + 12,
      cursorY - 14,
      'F2',
      7.8,
      DARK_TEXT
    );

    const trendPts = options.dashboard.valueTrend ?? [];
    if (trendPts.length === 0) {
      drawText(
        ops,
        'No inventory trend data',
        col3X + 90,
        cardBottom + dashH / 2,
        'F1',
        8,
        MUTED_TEXT
      );
    } else {
      const trLeft = col3X + 36;
      const trRight = col3X + col3W - 14;
      const trW = trRight - trLeft;
      const trBottom = cardBottom + 22;
      const trTop = cursorY - 36;
      const trH = trTop - trBottom;

      const niceTrendSteps = [
        1, 2, 5, 10, 20, 25, 50, 60, 100, 150, 200, 250, 500, 1_000, 2_000,
        2_500, 5_000, 10_000, 20_000, 25_000, 40_000, 50_000, 100_000, 200_000,
        250_000, 500_000, 1_000_000,
      ];
      const maxDollars = Math.max(0, ...trendPts.map((p) => p.dollars));
      const targetCeil = Math.max(4, maxDollars * 1.15);
      const step =
        niceTrendSteps.find((s) => s * 4 >= targetCeil) ??
        Math.ceil(targetCeil / 4);
      const yCeil = step * 4;

      drawLine(ops, trLeft, trBottom, trLeft, trTop, AXIS_LINE, 0.7);
      drawLine(ops, trLeft, trBottom, trRight, trBottom, AXIS_LINE, 0.7);

      [0, 1, 2, 3, 4].forEach((i) => {
        const y = trBottom + (i / 4) * trH;
        const lbl = formatTrendCompact(step * i, i === 0);
        drawText(
          ops,
          lbl,
          trLeft - 5 - estimateTextWidth(lbl, 6.8),
          y - 2.2,
          'F1',
          6.8,
          MUTED_TEXT
        );
      });

      const coords = trendPts.map((pt, idx) => {
        const x = trLeft + ((idx + 0.5) / trendPts.length) * trW;
        const y =
          trBottom +
          (yCeil > 0 ? Math.min(1, Math.max(0, pt.dollars / yCeil)) : 0) * trH;
        return { x, y, pt };
      });

      drawPolyline(ops, coords, TREND_LINE, 1.7);

      coords.forEach(({ x, y, pt }) => {
        drawCircle(ops, x, y, 3.2, TREND_DOT, TREND_LINE, 1.1);
        const valW = estimateTextWidth(pt.compactLabel, 6.8);
        drawText(
          ops,
          pt.compactLabel,
          x - valW / 2,
          y + 6.5,
          'F2',
          6.8,
          DARK_TEXT
        );
        const mW = estimateTextWidth(pt.label, 7);
        drawText(
          ops,
          pt.label,
          x - mW / 2,
          trBottom - 11,
          'F1',
          7,
          DARK_TEXT
        );
      });
    }

    cursorY -= dashH + 12;
  }

  // --- Table ---
  const rowH = 20;
  if (cursorY - 24 - rowH < BOTTOM_MARGIN) {
    pagesOps.push(ops);
    ops = [];
    cursorY = PAGE_H - 34;
    drawContinuationHeader(false);
  }
  cursorY = drawTableHeader(cursorY);

  if (options.rows.length === 0) {
    const emptyMsg =
      options.emptyMessage || 'No records match the current report filters.';
    drawText(ops, emptyMsg, MARGIN_X + 10, cursorY - 22, 'F1', 9, MUTED_TEXT);
    pagesOps.push(ops);
  } else {
    options.rows.forEach((row, rowIndex) => {
      if (cursorY - rowH < BOTTOM_MARGIN) {
        pagesOps.push(ops);
        ops = [];
        cursorY = PAGE_H - 34;
        drawContinuationHeader(true);
        cursorY = drawTableHeader(cursorY);
      }

      if (rowIndex % 2 === 1) {
        drawRect(ops, MARGIN_X, cursorY - rowH, CONTENT_W, rowH, ROW_ALT_BG);
      }
      drawLine(
        ops,
        MARGIN_X,
        cursorY - rowH,
        MARGIN_X + CONTENT_W,
        cursorY - rowH,
        BORDER,
        0.4
      );

      let x = MARGIN_X;
      columns.forEach((col, colIndex) => {
        const pad = 6;
        const rawVal = String(row[colIndex] ?? '');
        const badgeColors = getStatusBadgeColors(rawVal);

        if (badgeColors) {
          const fitted = fitTextToWidth(rawVal, col.width - pad * 2, 7.3);
          const textW = estimateTextWidth(fitted, 7.3);
          const badgeW = Math.min(col.width - 8, textW + 12);
          const badgeH = 13;
          const bx =
            col.align === 'right'
              ? x + col.width - pad - badgeW
              : col.align === 'center'
              ? x + (col.width - badgeW) / 2
              : x + pad;
          const by = cursorY - rowH + (rowH - badgeH) / 2;
          drawRect(
            ops,
            bx,
            by,
            badgeW,
            badgeH,
            badgeColors.bg,
            badgeColors.border,
            0.5
          );
          drawText(
            ops,
            fitted,
            bx + (badgeW - textW) / 2,
            by + 3.8,
            'F2',
            7.3,
            badgeColors.text
          );
        } else {
          const fitted = fitTextToWidth(rawVal, col.width - pad * 2, 8);
          const textW = estimateTextWidth(fitted, 8);
          const textX =
            col.align === 'right'
              ? x + col.width - pad - textW
              : col.align === 'center'
              ? x + (col.width - textW) / 2
              : x + pad;
          drawText(ops, fitted, textX, cursorY - 13, 'F1', 8, DARK_TEXT);
        }

        if (colIndex < columns.length - 1) {
          drawLine(
            ops,
            x + col.width,
            cursorY,
            x + col.width,
            cursorY - rowH,
            GRID_LINE,
            0.35
          );
        }
        x += col.width;
      });

      cursorY -= rowH;
    });

    // Optional Table Summary Footer Row (matches Total Inventory Value footer)
    if (options.footerRow) {
      const footerH = 22;
      if (cursorY - footerH < BOTTOM_MARGIN) {
        pagesOps.push(ops);
        ops = [];
        cursorY = PAGE_H - 34;
        drawContinuationHeader(true);
        cursorY = drawTableHeader(cursorY);
      }

      drawRect(ops, MARGIN_X, cursorY - footerH, CONTENT_W, footerH, FOOTER_BG);
      drawLine(
        ops,
        MARGIN_X,
        cursorY,
        MARGIN_X + CONTENT_W,
        cursorY,
        AXIS_LINE,
        1.0
      );
      drawLine(
        ops,
        MARGIN_X,
        cursorY - footerH,
        MARGIN_X + CONTENT_W,
        cursorY - footerH,
        BORDER,
        0.7
      );

      drawText(
        ops,
        fitTextToWidth(
          options.footerRow.label,
          columns
            .slice(0, options.footerRow.labelColSpan)
            .reduce((s, c) => s + c.width, 0) - 12,
          8.5
        ),
        MARGIN_X + 6,
        cursorY - 14.2,
        'F2',
        8.5,
        DARK_TEXT
      );

      for (const cell of options.footerRow.cells) {
        const col = columns[cell.colIndex];
        if (!col) continue;
        const colX =
          MARGIN_X +
          columns.slice(0, cell.colIndex).reduce((s, c) => s + c.width, 0);
        const pad = 6;
        const fitted = fitTextToWidth(cell.text, col.width - pad * 2, 8.5);
        const tw = estimateTextWidth(fitted, 8.5);
        const align = cell.align ?? col.align ?? 'left';
        const tx =
          align === 'right'
            ? colX + col.width - pad - tw
            : align === 'center'
            ? colX + (col.width - tw) / 2
            : colX + pad;
        drawText(ops, fitted, tx, cursorY - 14.2, 'F2', 8.5, DARK_TEXT);
      }
      cursorY -= footerH;
    }

    pagesOps.push(ops);
  }

  // Add consistent page footers
  const totalPages = pagesOps.length;
  pagesOps.forEach((pageOps, idx) => {
    drawLine(
      pageOps,
      MARGIN_X,
      28,
      MARGIN_X + CONTENT_W,
      28,
      BORDER,
      0.5
    );
    drawText(
      pageOps,
      `SAMAKI Medical Lab Stock and Inventory Management  -  ${options.title}`,
      MARGIN_X,
      17,
      'F1',
      8,
      MUTED_TEXT
    );
    const pageLabel = `Page ${idx + 1} of ${totalPages}`;
    drawText(
      pageOps,
      pageLabel,
      MARGIN_X + CONTENT_W - estimateTextWidth(pageLabel, 8),
      17,
      'F1',
      8,
      MUTED_TEXT
    );
  });

  // Assemble PDF 1.4 binary with exact byte offsets
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;

  const pushStr = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    byteOffset += bytes.length;
  };

  pushStr('%PDF-1.4\n');

  const offsets: number[] = [0];

  offsets[1] = byteOffset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjIds: number[] = [];
  const contentObjIds: number[] = [];
  for (let i = 0; i < totalPages; i++) {
    contentObjIds.push(5 + i * 2);
    pageObjIds.push(5 + i * 2 + 1);
  }

  offsets[2] = byteOffset;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>\nendobj\n`
  );

  offsets[3] = byteOffset;
  pushStr(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
  );

  offsets[4] = byteOffset;
  pushStr(
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'
  );

  for (let i = 0; i < totalPages; i++) {
    const contentId = contentObjIds[i];
    const pageId = pageObjIds[i];
    const streamStr = pagesOps[i].join('\n');
    const streamBytes = encoder.encode(streamStr);

    offsets[contentId] = byteOffset;
    pushStr(`${contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    chunks.push(streamBytes);
    byteOffset += streamBytes.length;
    pushStr('\nendstream\nendobj\n');

    offsets[pageId] = byteOffset;
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
  }

  const xrefOffset = byteOffset;
  const totalObjects = 5 + totalPages * 2;
  pushStr(`xref\n0 ${totalObjects}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < totalObjects; id++) {
    const off = String(offsets[id]).padStart(10, '0');
    pushStr(`${off} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const out = new Uint8Array(byteOffset);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

export function downloadPdfReport(options: PdfReportOptions): void {
  const bytes = buildPdfBytes(options);
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = options.filename.endsWith('.pdf')
    ? options.filename
    : `${options.filename}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
