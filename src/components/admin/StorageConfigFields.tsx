'use client';

import React, { useState, useEffect } from 'react';
import { HardDrive } from 'lucide-react';
import { formatStorageCapacity } from '@/lib/price';

type StorageMode = 'SSD' | 'HDD' | 'BOTH';

interface StorageConfigFieldsProps {
  storageGb: string;
  storageType: string;
  onChange: (next: { storageGb: string; storageType: string }) => void;
  compact?: boolean;
}

function detectMode(storageType: string): StorageMode {
  const st = (storageType || '').toLowerCase();
  if (st.includes('+') || (st.includes('ssd') && st.includes('hdd'))) {
    return 'BOTH';
  }
  if (st.includes('hdd')) {
    return 'HDD';
  }
  return 'SSD';
}

function parseSizeToGb(token: string, fallback: string): string {
  const m = token.match(/(\d+(?:\.\d+)?)\s*(gb|tb)/i);
  if (!m) return fallback;
  const num = Number(m[1]);
  if (m[2].toUpperCase() === 'TB') return String(Math.round(num * 1024));
  return String(Math.round(num));
}

function parseDualCapacities(storageType: string): { ssdGb: string; hddGb: string } {
  const parts = (storageType || '').split('+');
  let ssdGb = '256';
  let hddGb = '1024';
  for (const part of parts) {
    if (/ssd/i.test(part)) ssdGb = parseSizeToGb(part, ssdGb);
    else if (/hdd/i.test(part)) hddGb = parseSizeToGb(part, hddGb);
  }
  return { ssdGb, hddGb };
}

export default function StorageConfigFields({
  storageGb,
  storageType,
  onChange,
  compact = false,
}: StorageConfigFieldsProps) {
  const [mode, setMode] = useState<StorageMode>(() => detectMode(storageType));
  const initialDual = parseDualCapacities(storageType);
  const [ssdGb, setSsdGb] = useState<string>(initialDual.ssdGb);
  const [hddGb, setHddGb] = useState<string>(initialDual.hddGb);

  useEffect(() => {
    const detected = detectMode(storageType);
    setMode(detected);
    if (detected === 'BOTH') {
      const parsed = parseDualCapacities(storageType);
      setSsdGb(parsed.ssdGb);
      setHddGb(parsed.hddGb);
    }
  }, [storageType]);

  const handleModeSwitch = (nextMode: StorageMode) => {
    setMode(nextMode);
    if (nextMode === 'SSD') {
      const nextGb = ['128', '256', '512', '1024', '2048', '4096'].includes(storageGb)
        ? storageGb
        : '512';
      onChange({
        storageGb: nextGb,
        storageType: `${formatStorageCapacity(Number(nextGb))} NVMe SSD`,
      });
    } else if (nextMode === 'HDD') {
      const nextGb = ['256', '320', '500', '1024', '2048', '4096'].includes(storageGb)
        ? storageGb
        : '1024';
      onChange({
        storageGb: nextGb,
        storageType: `${formatStorageCapacity(Number(nextGb))} SATA HDD`,
      });
    } else {
      const s = ssdGb || '256';
      const h = hddGb || '1024';
      onChange({
        storageGb: String(Number(s) + Number(h)),
        storageType: `${formatStorageCapacity(Number(s))} SSD + ${formatStorageCapacity(Number(h))} HDD`,
      });
    }
  };

  const handleDualChange = (nextSsd: string, nextHdd: string) => {
    setSsdGb(nextSsd);
    setHddGb(nextHdd);
    onChange({
      storageGb: String(Number(nextSsd) + Number(nextHdd)),
      storageType: `${formatStorageCapacity(Number(nextSsd))} SSD + ${formatStorageCapacity(Number(nextHdd))} HDD`,
    });
  };

  const inputCls = compact
    ? 'w-full bg-[#F7F8FA] border border-[#E8E8E8] rounded-xl p-2.5 outline-none focus:border-blue-600 text-xs font-semibold text-slate-800'
    : 'w-full bg-[#F7F8FA] border border-[#E8E8E8] rounded-xl p-3 outline-none focus:border-blue-600 text-xs font-semibold text-slate-800';

  return (
    <div className="space-y-2.5 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="font-bold text-slate-700 text-xs flex items-center gap-1.5">
          <HardDrive className="w-3.5 h-3.5 text-blue-600" />
          <span>Storage Configuration *</span>
        </label>

        {/* 3 Mode Switcher Pills */}
        <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200/80">
          {(
            [
              { id: 'SSD', label: 'SSD Only' },
              { id: 'HDD', label: 'Hard Disk (HDD)' },
              { id: 'BOTH', label: 'Both (SSD + HDD)' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleModeSwitch(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                mode === opt.id
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'BOTH' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">SSD Capacity</label>
            <select
              value={ssdGb}
              onChange={(e) => handleDualChange(e.target.value, hddGb)}
              className={inputCls}
            >
              <option value="128">128 GB SSD</option>
              <option value="256">256 GB SSD</option>
              <option value="512">512 GB SSD</option>
              <option value="1024">1 TB SSD</option>
              <option value="2048">2 TB SSD</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">HDD Capacity</label>
            <select
              value={hddGb}
              onChange={(e) => handleDualChange(ssdGb, e.target.value)}
              className={inputCls}
            >
              <option value="320">320 GB HDD</option>
              <option value="500">500 GB HDD</option>
              <option value="1024">1 TB HDD</option>
              <option value="2048">2 TB HDD</option>
              <option value="4096">4 TB HDD</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Combined Label</label>
            <input
              type="text"
              value={storageType}
              onChange={(e) => onChange({ storageGb, storageType: e.target.value })}
              placeholder="e.g. 256GB SSD + 1TB HDD"
              className={inputCls}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {mode === 'HDD' ? 'Hard Disk Capacity' : 'SSD Capacity'}
            </label>
            <select
              value={storageGb}
              onChange={(e) => {
                const gb = e.target.value;
                const cap = formatStorageCapacity(Number(gb));
                onChange({
                  storageGb: gb,
                  storageType: mode === 'HDD' ? `${cap} SATA HDD` : `${cap} NVMe SSD`,
                });
              }}
              className={inputCls}
            >
              {mode === 'HDD' ? (
                <>
                  <option value="256">256 GB HDD</option>
                  <option value="320">320 GB HDD</option>
                  <option value="500">500 GB HDD</option>
                  <option value="1024">1 TB HDD</option>
                  <option value="2048">2 TB HDD</option>
                  <option value="4096">4 TB HDD</option>
                </>
              ) : (
                <>
                  <option value="128">128 GB SSD</option>
                  <option value="256">256 GB SSD</option>
                  <option value="512">512 GB SSD</option>
                  <option value="1024">1 TB SSD</option>
                  <option value="2048">2 TB SSD</option>
                  <option value="4096">4 TB SSD</option>
                </>
              )}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Storage Type &amp; Interface
            </label>
            <input
              type="text"
              value={storageType}
              onChange={(e) => onChange({ storageGb, storageType: e.target.value })}
              placeholder={mode === 'HDD' ? 'e.g. 1TB SATA HDD' : 'e.g. 512GB M.2 NVMe SSD'}
              className={inputCls}
            />
          </div>
        </div>
      )}
    </div>
  );
}
