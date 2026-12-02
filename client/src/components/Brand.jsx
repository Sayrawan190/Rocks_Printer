import { useId } from 'react';

// ROCKS symbol: three-point crown resting on a cracked rock.
// Cracks are cut out with a mask so the mark works on any background.
export function LogoMark({ size = 40, className = '', title = 'ROCKS' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`logo-mark ${className}`} width={size} height={size} viewBox="4 4 92 92" role="img" aria-label={title}>
      <defs>
        <mask id={`rk-${id}`}>
          <rect x="0" y="0" width="100" height="100" fill="#fff" />
          <path
            d="M50 48 46 61 53 72 48 92M46 61 34 65 16 63M34 65 31 78 8 82M53 72 66 67 84 69M66 67 70 80 92 83"
            fill="none" stroke="#000" strokeWidth="3.4" strokeLinejoin="round"
          />
        </mask>
      </defs>
      <path fill="currentColor" d="M31 46 26 22 39 33 50 8 61 33 74 22 69 46Z" />
      <path fill="currentColor" mask={`url(#rk-${id})`} d="M38 50h24l10 5 8 9 6 12 6 14H8l6-14 6-12 8-9Z" />
    </svg>
  );
}

export function Wordmark({ className = '' }) {
  return <span className={`wordmark ${className}`} dir="ltr">ROCKS</span>;
}

export function BrandLockup({ size = 34, className = '' }) {
  return (
    <span className={`brand-lockup ${className}`} dir="ltr">
      <LogoMark size={size} />
      <Wordmark />
    </span>
  );
}
