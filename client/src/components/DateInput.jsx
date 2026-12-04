import React, { useRef } from 'react';
import { Calendar } from 'lucide-react';
import { formatInputDate } from '../utils/dateUtils';

/**
 * Locale-independent Pakistan-standard Date Input (DD/MM/YYYY).
 * Keeps internal value & onChange event strictly compatible with native <input type="date"> (YYYY-MM-DD),
 * while ALWAYS displaying DD/MM/YYYY regardless of browser/OS locale.
 */
export default function DateInput({
  value = '',
  onChange,
  min,
  max,
  required,
  disabled,
  placeholder = 'dd/mm/yyyy',
  style = {},
  className = '',
  hideIcon = false,
  ...rest
}) {
  const inputRef = useRef(null);
  const formatted = value ? formatInputDate(value) : '';

  const openPicker = () => {
    if (disabled || !inputRef.current) return;
    try {
      if (typeof inputRef.current.showPicker === 'function') {
        inputRef.current.showPicker();
      } else {
        inputRef.current.focus();
      }
    } catch (_) {
      inputRef.current.focus();
    }
  };

  return (
    <span
      className={`pk-date-input ${className}`}
      onClick={openPicker}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '6px',
        background: disabled ? '#f1f5f9' : '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '6px',
        padding: '5px 10px',
        fontSize: '0.85rem',
        color: formatted ? '#1e293b' : '#94a3b8',
        fontWeight: formatted ? 600 : 400,
        minWidth: '126px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        userSelect: 'none',
        boxSizing: 'border-box',
        ...style,
      }}
    >
      <span style={{ letterSpacing: '0.02em', whiteSpace: 'nowrap', pointerEvents: 'none' }}>
        {formatted || placeholder}
      </span>
      {!hideIcon && (
        <Calendar
          size={14}
          className="pk-date-icon"
          style={{ color: '#64748b', flexShrink: 0, pointerEvents: 'none' }}
        />
      )}
      <input
        ref={inputRef}
        type="date"
        value={value || ''}
        onChange={onChange}
        min={min}
        max={max}
        required={required}
        disabled={disabled}
        aria-label={rest['aria-label'] || 'Select date (DD/MM/YYYY)'}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: disabled ? 'not-allowed' : 'pointer',
          margin: 0,
          padding: 0,
          border: 'none',
        }}
        {...rest}
      />
    </span>
  );
}
