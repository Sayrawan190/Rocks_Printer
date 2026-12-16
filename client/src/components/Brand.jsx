// Official ROCKS logo files (client/public/brand). Never redraw, recolour, stretch or add effects.
// The symbol is the same on dark and light; the wordmark and stacked logo have a version per background.

const SYMBOL_RATIO = 218.5 / 234.5;   // width / height of the symbol artwork
const WORDMARK_RATIO = 545.5 / 113;
const STACKED_RATIO = 545.5 / 402;

// The symbol (three peaks). `size` is its height in px; keep it at 16px or more.
export function LogoMark({ size = 40, className = '', title = 'ROCKS' }) {
  return (
    <img
      className={`logo-mark ${className}`}
      src="/brand/rocks-symbol.svg"
      width={Math.round(size * SYMBOL_RATIO)}
      height={size}
      alt={title}
      draggable="false"
    />
  );
}

// Wide wordmark; swaps to the light-background version in light mode. Keep it 90px wide or more.
export function Wordmark({ height = 26, className = '' }) {
  const width = Math.round(height * WORDMARK_RATIO);
  return (
    <span className={`wordmark ${className}`} role="img" aria-label="ROCKS" dir="ltr">
      <img className="on-dark" src="/brand/rocks-wordmark-on-dark.svg" width={width} height={height} alt="" draggable="false" />
      <img className="on-light" src="/brand/rocks-wordmark-on-light.svg" width={width} height={height} alt="" draggable="false" />
    </span>
  );
}

// Primary stacked logo, used on dark surfaces only (login). Keep it 80px tall or more.
export function StackedLogo({ width = 200, className = '' }) {
  return (
    <img
      className={`stacked-logo ${className}`}
      src="/brand/rocks-stacked-on-dark.svg"
      width={width}
      height={Math.round(width / STACKED_RATIO)}
      alt="ROCKS"
      draggable="false"
    />
  );
}
