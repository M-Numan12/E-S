import React from 'react';

const BrandLogo = ({ size = 44, variant = 'default', className = '' }) => {
  const uid = `ht-${variant}-${size}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Haji Tariq Cement HT Logo"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#111113" />
          <stop offset="55%" stopColor="#27272a" />
          <stop offset="100%" stopColor="#141417" />
        </linearGradient>
        <linearGradient id={`${uid}-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="48%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
        <linearGradient id={`${uid}-border`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="50%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
      </defs>

      <rect
        x="4"
        y="4"
        width="112"
        height="112"
        rx="24"
        fill={`url(#${uid}-bg)`}
        stroke={`url(#${uid}-border)`}
        strokeWidth="3.5"
      />
      <rect
        x="10.5"
        y="10.5"
        width="99"
        height="99"
        rx="18"
        fill="none"
        stroke="rgba(255,255,255,0.1)"
        strokeWidth="1.2"
      />

      {/* Letter H (Crisp Pure White) */}
      <rect x="22" y="27" width="13" height="63" rx="2.5" fill="#ffffff" />
      <rect x="51" y="27" width="13" height="63" rx="2.5" fill="#ffffff" />
      <rect x="33" y="53" width="20" height="12" fill="#ffffff" />

      {/* Interlocking Letter T (Champagne Gold) */}
      <path
        d="M51 27 H95.5 C96.88 27 98 28.12 98 29.5 V37.5 C98 38.88 96.88 40 95.5 40 H51 V27 Z"
        fill={`url(#${uid}-gold)`}
      />
      <rect x="73" y="38" width="13" height="52" rx="2.5" fill={`url(#${uid}-gold)`} />

      {/* Structural Foundation Accent Line */}
      <rect x="22" y="96" width="76" height="4.5" rx="2.25" fill={`url(#${uid}-gold)`} opacity="0.92" />
    </svg>
  );
};

export default BrandLogo;
