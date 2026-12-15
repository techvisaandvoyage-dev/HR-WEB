import React, { useRef, useState } from 'react';
import { uploadFileToStorage, deleteFileFromStorage } from '../../utils/firebaseStorage';

export const DEFAULT_FOOTER_LOGO = {
  type: 'same',
  text: 'sahijob',
  accentText: '.com',
  imageUrl: '',
  altText: 'sahijob.com',
  height: 34,
  offsetX: 0,
};

/**
 * Shared FooterLogoEditor Component
 * Used in both Homepage -> Upload Logo and Footer & Icons -> General Content
 * so admins can configure a dedicated footer logo (e.g. light version for dark footer)
 * from either location.
 */
const FooterLogoEditor = ({ footerLogo, navbarLogo, onChange }) => {
  const fileInputRef = useRef(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');

  const cfg = { ...DEFAULT_FOOTER_LOGO, ...(footerLogo || {}) };

  const updateField = (patch) => {
    onChange({ ...cfg, ...patch });
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 1024 * 1024 * 5) {
      setUploadError('Logo file size should be less than 5MB.');
      return;
    }

    try {
      setIsUploading(true);
      setUploadProgress(10);
      setUploadError('');

      const oldUrl = cfg.imageUrl;
      const downloadURL = await uploadFileToStorage(file, 'branding/logos', (progress) => {
        setUploadProgress(progress);
      });

      updateField({
        type: 'image',
        imageUrl: downloadURL,
      });
      setUploadProgress(100);

      if (oldUrl && oldUrl.startsWith('https://firebasestorage') && oldUrl !== downloadURL) {
        deleteFileFromStorage(oldUrl).catch(console.error);
      }
    } catch (err) {
      console.error('Firebase storage upload failed:', err);
      setUploadError('Failed to upload image to Firebase Storage. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveImage = async () => {
    const oldUrl = cfg.imageUrl;

    updateField({
      type: 'same',
      imageUrl: '',
    });

    if (fileInputRef.current) fileInputRef.current.value = '';
    setUploadProgress(0);
    setUploadError('');

    if (oldUrl && oldUrl.startsWith('https://firebasestorage')) {
      try {
        await deleteFileFromStorage(oldUrl);
      } catch (err) {
        console.error('Error deleting footer logo from Firebase Storage:', err);
      }
    }
  };

  const renderPreview = () => {
    if (cfg.type === 'image') {
      if (cfg.imageUrl) {
        return (
          <img
            src={cfg.imageUrl}
            alt={cfg.altText || 'Footer Logo'}
            style={{
              height: `${cfg.height || 34}px`,
              width: 'auto',
              objectFit: 'contain',
              objectPosition: 'left center',
              marginLeft: `${cfg.offsetX || 0}px`,
            }}
            className="max-w-[240px]"
          />
        );
      }
      return (
        <span className="text-sm font-medium text-gray-400 italic">
          No footer logo uploaded yet
        </span>
      );
    }

    if (cfg.type === 'text') {
      return (
        <div className="text-2xl font-black tracking-tight select-none text-white">
          <span>{cfg.text || 'sahijob'}</span>
          <span className="text-emerald-400">{cfg.accentText ?? '.com'}</span>
        </div>
      );
    }

    // type === 'same': preview navbar logo if available
    if (navbarLogo?.type === 'image' && navbarLogo?.imageUrl) {
      return (
        <img
          src={navbarLogo.imageUrl}
          alt={navbarLogo.altText || 'Navbar Logo'}
          style={{ height: `${navbarLogo.height || 34}px` }}
          className="object-contain max-w-[240px]"
        />
      );
    }

    return (
      <div className="text-2xl font-black tracking-tight select-none text-white">
        <span>{navbarLogo?.text || 'SahiJob'}</span>
        <span className="text-emerald-400">{navbarLogo?.accentText ?? '.com'}</span>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Logo Mode Selector */}
      <div>
        <label className="block text-sm font-semibold text-gray-700 mb-2">
          Footer Logo Source
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl">
          {[
            { id: 'same', label: 'Same as Navbar Logo' },
            { id: 'image', label: 'Custom Footer Image' },
            { id: 'text', label: 'Branded Text Logo' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateField({ type: opt.id })}
              className={`px-4 py-2.5 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                cfg.type === opt.id
                  ? 'border-green-600 bg-green-50 text-green-800 shadow-sm'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Dark-Footer Preview */}
      <div className="space-y-2">
        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">
          Footer Logo Preview (Dark Background)
        </label>
        <div className="bg-[#0d1522] border border-gray-800 rounded-2xl p-6 flex items-center min-h-[88px]">
          {renderPreview()}
        </div>
      </div>

      {/* Mode-specific controls */}
      {cfg.type === 'image' && (
        <div className="space-y-5 pt-4 border-t border-gray-100">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">
              Upload Footer Logo Image
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <input
                type="file"
                ref={fileInputRef}
                accept="image/png, image/jpeg, image/webp, image/svg+xml"
                onChange={handleFileUpload}
                disabled={isUploading}
                className="block w-full max-w-md text-sm text-gray-500 file:mr-4 file:py-2.5 file:px-5 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-green-50 file:text-green-700 hover:file:bg-green-100 cursor-pointer disabled:opacity-50"
              />
              {cfg.imageUrl && (
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  className="px-4 py-2 text-xs font-bold text-red-600 hover:bg-red-50 rounded-lg border border-red-200 transition-colors cursor-pointer"
                >
                  Remove Footer Logo
                </button>
              )}
            </div>

            {isUploading && (
              <div className="mt-3 max-w-md space-y-1">
                <div className="flex justify-between text-xs font-bold text-green-800">
                  <span>Uploading to Firebase Storage...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-green-600 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {uploadError && (
              <p className="mt-2 text-xs font-bold text-red-600">{uploadError}</p>
            )}

            {!isUploading && cfg.imageUrl && cfg.imageUrl.startsWith('https://firebasestorage') && (
              <p className="mt-2 text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                <svg className="w-4 h-4 text-emerald-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                </svg>
                Uploaded to Firebase Storage
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                Logo Height in Footer ({cfg.height || 34}px)
              </label>
              <input
                type="range"
                min="24"
                max="60"
                step="2"
                value={cfg.height || 34}
                onChange={(e) => updateField({ height: Number(e.target.value) })}
                className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-green-600"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                Footer Logo Alt Text
              </label>
              <input
                type="text"
                value={cfg.altText || ''}
                onChange={(e) => updateField({ altText: e.target.value })}
                placeholder="e.g. sahijob.com"
                className="w-full px-4 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
              />
            </div>

            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-semibold text-gray-700">
                  Horizontal Left Alignment ({cfg.offsetX || 0}px)
                </label>
                {(cfg.offsetX || 0) !== 0 && (
                  <button
                    type="button"
                    onClick={() => updateField({ offsetX: 0 })}
                    className="text-xs font-semibold text-green-700 hover:underline cursor-pointer"
                  >
                    Reset to 0px
                  </button>
                )}
              </div>
              <input
                type="range"
                min="-24"
                max="24"
                step="1"
                value={cfg.offsetX || 0}
                onChange={(e) => updateField({ offsetX: Number(e.target.value) })}
                className="w-full max-w-md h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-green-600"
              />
              <p className="text-xs text-gray-500 mt-1">
                Use negative values (e.g. -8px) if your logo image has transparent left padding so it aligns cleanly with the text below.
              </p>
            </div>
          </div>
        </div>
      )}

      {cfg.type === 'text' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-gray-100">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Footer Primary Text (White)
            </label>
            <input
              type="text"
              value={cfg.text || ''}
              onChange={(e) => updateField({ text: e.target.value })}
              placeholder="e.g. sahijob"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500 font-medium"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">
              Footer Accent Text (Green)
            </label>
            <input
              type="text"
              value={cfg.accentText ?? '.com'}
              onChange={(e) => updateField({ accentText: e.target.value })}
              placeholder="e.g. .com"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500 font-medium"
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default FooterLogoEditor;
