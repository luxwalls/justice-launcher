import { useEffect, useMemo, useRef, useState } from 'react';
import { Aurora } from '../components/Aurora';
import { Icon } from '../components/Icons';
import {
  drawSkinFace,
  drawSkinFront,
  loadImageFromDataUrl,
  readFileAsDataUrl,
} from '../lib/skin';
import type { Profile } from '../lib/types';

interface Props {
  profile: Profile;
  onSave: (profile: Profile) => Promise<void>;
}

export function SkinsPage({ profile, onSave }: Props) {
  const [draft, setDraft] = useState<Profile>(profile);
  const [fileError, setFileError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [bodyOk, setBodyOk] = useState(true);
  const [faceOk, setFaceOk] = useState(true);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);
  const faceRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    setDraft(profile);
    setSaved(false);
  }, [profile]);

  useEffect(() => setBodyOk(true), [draft.name]);
  useEffect(() => setFaceOk(true), [draft.name]);

  const trimmed = draft.name.trim();
  const dirty = useMemo(
    () =>
      draft.name !== profile.name ||
      draft.model !== profile.model ||
      (draft.skinDataUrl ?? null) !== (profile.skinDataUrl ?? null),
    [draft, profile],
  );

  // Draw the uploaded skin (front view + face) on canvas.
  useEffect(() => {
    if (!draft.skinDataUrl) return;
    let cancelled = false;
    loadImageFromDataUrl(draft.skinDataUrl)
      .then((img) => {
        if (cancelled) return;
        if (frontRef.current) drawSkinFront(frontRef.current, img, draft.model === 'slim');
        if (faceRef.current) drawSkinFace(faceRef.current, img);
      })
      .catch(() => setFileError('Could not read this image. Use a 64x64 PNG skin file.'));
    return () => {
      cancelled = true;
    };
  }, [draft.skinDataUrl, draft.model]);

  const acceptFile = async (file: File | undefined | null) => {
    if (!file) return;
    setFileError('');
    if (!/image\/png/.test(file.type)) {
      setFileError('Skin files must be PNG images (64x64 pixels).');
      return;
    }
    if (file.size > 1024 * 1024) {
      setFileError('That file is larger than 1 MB.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const img = await loadImageFromDataUrl(dataUrl);
      if (img.width !== 64 || img.height !== 64) {
        setFileError(`Skin is ${img.width}x${img.height}. Minecraft skins must be 64x64.`);
        return;
      }
      setDraft((d) => ({ ...d, skinDataUrl: dataUrl }));
    } catch {
      setFileError('Could not read this file.');
    }
  };

  const apply = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      await onSave({
        name: trimmed || 'Player',
        model: draft.model,
        skinDataUrl: draft.skinDataUrl ?? null,
      });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2400);
    } finally {
      setSaving(false);
    }
  };

  const hasUpload = !!draft.skinDataUrl;
  const showRemoteBody = !hasUpload && !!trimmed && bodyOk;
  const showRemoteFace = !hasUpload && !!trimmed && faceOk;

  return (
    <div className="page-scroll">
      <div className="page-hdr">
        <div>
          <div className="page-title">
            Skins <span>&amp; Profile</span>
          </div>
          <div className="page-sub">
            Set your player name, skin model and skin. Saved locally for offline play.
          </div>
        </div>
      </div>

      <div className="skin-layout">
        {/* Preview */}
        <div className="panel skin-stage">
          <Aurora className="stage-bg" />
          <div className="stage-glow" />
          <span className="stage-label">Preview</span>
          <div className="stage-body">
            {hasUpload ? (
              <canvas ref={frontRef} className="skin-canvas" />
            ) : showRemoteBody ? (
              <img
                className="skin-body-img"
                src={`https://mc-heads.net/body/${encodeURIComponent(trimmed)}/280`}
                alt={`${trimmed} skin preview`}
                onError={() => setBodyOk(false)}
              />
            ) : (
              <div className="skin-placeholder">
                <Icon name="user" size={46} />
                <span>{trimmed ? 'No skin preview for this name' : 'Enter a username'}</span>
              </div>
            )}
          </div>
          <div className="stage-foot">
            {hasUpload ? 'Uploaded skin (front view)' : 'Skin from the player name (via mc-heads.net)'}
          </div>
        </div>

        {/* Controls */}
        <div className="skin-side">
          <div className="panel">
            <div className="panel-title">Profile</div>
            <div className="profile-row">
              <div className="profile-av">
                {hasUpload ? (
                  <canvas ref={faceRef} className="face-canvas" />
                ) : showRemoteFace ? (
                  <img
                    src={`https://mc-heads.net/avatar/${encodeURIComponent(trimmed)}/80`}
                    alt=""
                    onError={() => setFaceOk(false)}
                  />
                ) : (
                  <span>{(trimmed[0] ?? 'P').toUpperCase()}</span>
                )}
              </div>
              <div className="profile-fields">
                <label className="cm-label" htmlFor="skin-name">
                  Player name
                </label>
                <input
                  id="skin-name"
                  className="cm-input"
                  value={draft.name}
                  maxLength={16}
                  placeholder="Player"
                  onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                />
                <div className="cm-hint">
                  3 to 16 characters. Offline profiles use this name in game.
                </div>
              </div>
            </div>

            <div className="set-field">
              <label>Skin model</label>
              <div className="cm-loader-tabs">
                <button
                  className={`cm-ltab ${draft.model === 'classic' ? 'active' : ''}`}
                  onClick={() => setDraft((d) => ({ ...d, model: 'classic' }))}
                >
                  Classic · Steve (4px arms)
                </button>
                <button
                  className={`cm-ltab ${draft.model === 'slim' ? 'active' : ''}`}
                  onClick={() => setDraft((d) => ({ ...d, model: 'slim' }))}
                >
                  Slim · Alex (3px arms)
                </button>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-title">Skin file</div>
            <div
              className={`drop-zone ${drag ? 'drag' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                acceptFile(e.dataTransfer.files?.[0]);
              }}
            >
              <Icon name="upload" size={20} />
              <div>
                <b>Drop a skin PNG here</b>
                <span>64x64 pixels, classic or slim layout</span>
              </div>
              <button className="btn" onClick={() => fileRef.current?.click()}>
                Choose file
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png"
                hidden
                onChange={(e) => {
                  acceptFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>

            {hasUpload && (
              <button
                className="link-btn"
                onClick={() => setDraft((d) => ({ ...d, skinDataUrl: null }))}
              >
                Remove uploaded skin and use the name instead
              </button>
            )}
            {fileError && <div className="cm-notice red">{fileError}</div>}
            <div className="cm-hint">
              With an uploaded file, the preview shows the front view drawn from the PNG.
              Without one, the launcher loads the skin linked to the player name.
            </div>
          </div>

          <div className="skin-actions">
            <span className={`save-state ${dirty ? 'dirty' : ''}`}>
              {dirty ? 'Unsaved changes' : saved ? 'Profile saved' : 'Profile is up to date'}
            </span>
            <button className="btn primary lg" onClick={apply} disabled={!dirty || saving}>
              <Icon name={saved ? 'check' : 'spark'} size={15} />
              {saving ? 'Saving…' : 'Apply profile'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
