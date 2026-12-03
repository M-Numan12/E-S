import React from 'react';

const BrandLogo = ({ size = 44, variant = 'default', className = '' }) => {
  const uid = `hct-${variant}-${size}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Haji Cement Traders HCT Logo"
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
          <stop offset="48%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#d97706" />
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
      <rect x="16" y="34" width="7.5" height="50" rx="2" fill="#ffffff" />
      <rect x="32" y="34" width="7.5" height="50" rx="2" fill="#ffffff" />
      <rect x="22.5" y="54.5" width="10.5" height="8.5" fill="#ffffff" />

      {/* Center Letter C (Champagne Gold) */}
      <path
        d="M 69 42.5 C 66.5 38.5 63.2 37.5 59 37.5 C 52.2 37.5 49.4 44.5 49.4 59 C 49.4 73.5 52.2 80.5 59 80.5 C 63.2 80.5 66.5 79.5 69 75.5"
        fill="none"
        stroke={`url(#${uid}-gold)`}
        strokeWidth="7.8"
        strokeLinecap="round"
      />

      {/* Letter T (Crisp Pure White) */}
      <rect x="77" y="34" width="27" height="8.5" rx="2" fill="#ffffff" />
      <rect x="86.75" y="41" width="7.5" height="43" rx="2" fill="#ffffff" />

      {/* Structural Foundation Accent Line */}
      <rect x="16" y="93" width="88" height="4.5" rx="2.25" fill={`url(#${uid}-gold)`} opacity="0.95" />
    </svg>
  );
};

export default BrandLogo;
