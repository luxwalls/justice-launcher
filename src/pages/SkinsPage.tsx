import { useEffect, useMemo, useRef, useState } from 'react';
import { Aurora } from '../components/Aurora';
import { Icon } from '../components/Icons';
import {
  drawCape,
  drawSkinBack,
  drawSkinFace,
  drawSkinFront,
  loadImageFromDataUrl,
  loadImageFromUrl,
  readFileAsDataUrl,
  urlToDataUrl,
} from '../lib/skin';
import type { Profile } from '../lib/types';
import { capeUrl, findDesign, skinUrl, WARDROBE, type WardrobeDesign } from '../lib/wardrobe';

interface Props {
  profile: Profile;
  onSave: (profile: Profile) => Promise<void>;
  /** When signed in, the account owns the player name. */
  lockedName?: string | null;
  onManageAccount?: () => void;
}

/** Small canvas with one cape texture drawn on it. */
function CapeThumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    loadImageFromUrl(capeUrl(id))
      .then((img) => {
        if (!cancelled && ref.current) drawCape(ref.current, img, 5);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id]);
  return <canvas ref={ref} className="cape-thumb" />;
}

/** Small face preview of the matching skin. */
function FaceThumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    loadImageFromUrl(skinUrl(id))
      .then((img) => {
        if (!cancelled && ref.current) drawSkinFace(ref.current, img);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id]);
  return <canvas ref={ref} className="face-thumb" />;
}

export function SkinsPage({ profile, onSave, lockedName, onManageAccount }: Props) {
  const [draft, setDraft] = useState<Profile>(profile);
  const [fileError, setFileError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [bodyOk, setBodyOk] = useState(true);
  const [faceOk, setFaceOk] = useState(true);
  const [drag, setDrag] = useState(false);
  const [view, setView] = useState<'front' | 'back'>('front');
  const [capeImg, setCapeImg] = useState<HTMLImageElement | null>(null);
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
      (!lockedName && draft.name !== profile.name) ||
      draft.model !== profile.model ||
      (draft.skinDataUrl ?? null) !== (profile.skinDataUrl ?? null) ||
      (draft.capeId ?? null) !== (profile.capeId ?? null),
    [draft, profile],
  );

  const hasUpload = !!draft.skinDataUrl;
  const hasCape = !!draft.capeId;
  const canCanvas = hasUpload || hasCape;
  const showRemoteBody = !canCanvas && !!trimmed && bodyOk;
  const showRemoteFace = !canCanvas && !!trimmed && faceOk;
  const capeDesign = findDesign(draft.capeId);

  // Load the cape texture for the preview.
  useEffect(() => {
    if (!draft.capeId) {
      setCapeImg(null);
      return;
    }
    let cancelled = false;
    loadImageFromUrl(capeUrl(draft.capeId))
      .then((img) => {
        if (!cancelled) setCapeImg(img);
      })
      .catch(() => {
        if (!cancelled) setCapeImg(null);
      });
    return () => {
      cancelled = true;
    };
  }, [draft.capeId]);

  // Draw the skin (front or back + cape) and the face on canvas.
  useEffect(() => {
    if (!canCanvas) return;
    let cancelled = false;
    const source: Promise<HTMLImageElement> = draft.skinDataUrl
      ? loadImageFromDataUrl(draft.skinDataUrl)
      : loadImageFromUrl(skinUrl(draft.capeId ?? ''));
    source
      .then((img) => {
        if (cancelled) return;
        const slim = draft.model === 'slim';
        if (frontRef.current) {
          if (view === 'back') drawSkinBack(frontRef.current, img, slim, capeImg);
          else drawSkinFront(frontRef.current, img, slim);
        }
        if (faceRef.current) drawSkinFace(faceRef.current, img);
      })
      .catch(() => setFileError('Could not read this image. Use a 64x64 PNG skin file.'));
    return () => {
      cancelled = true;
    };
  }, [draft.skinDataUrl, draft.model, draft.capeId, capeImg, view, canCanvas]);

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

  const pickCape = async (design: WardrobeDesign | null) => {
    setFileError('');
    if (!design) {
      setDraft((d) => ({ ...d, capeId: null }));
      return;
    }
    try {
      // Each cape has a matching skin. Pick both together.
      const dataUrl = await urlToDataUrl(skinUrl(design.id));
      setDraft((d) => ({
        ...d,
        capeId: design.id,
        skinDataUrl: dataUrl,
        model: 'classic',
      }));
    } catch {
      setDraft((d) => ({ ...d, capeId: design.id }));
      setFileError('Could not load the matching skin image.');
    }
  };

  const apply = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      await onSave({
        name: lockedName || trimmed || 'Player',
        model: draft.model,
        skinDataUrl: draft.skinDataUrl ?? null,
        capeId: draft.capeId ?? null,
      });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2400);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-hdr">
        <div>
          <div className="page-title">
            Skins <span>&amp; Wardrobe</span>
          </div>
          <div className="page-sub">
            Set your player name, upload a skin, and pick one of 20 capes with a matching
            skin. Saved locally for offline play.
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
            {canCanvas ? (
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
            {canCanvas ? (
              <div className="view-toggle">
                <button
                  className={view === 'front' ? 'on' : ''}
                  onClick={() => setView('front')}
                >
                  Front
                </button>
                <button
                  className={view === 'back' ? 'on' : ''}
                  onClick={() => setView('back')}
                >
                  Back{capeDesign ? ` · ${capeDesign.name} cape` : ''}
                </button>
              </div>
            ) : (
              'Skin from the player name (via mc-heads.net)'
            )}
          </div>
        </div>

        {/* Controls */}
        <div className="skin-side">
          <div className="panel">
            <div className="panel-title">Profile</div>
            <div className="profile-row">
              <div className="profile-av">
                {canCanvas ? (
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
                  disabled={!!lockedName}
                  onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                />
                <div className="cm-hint">
                  {lockedName ? (
                    <>
                      Signed in as <b>{lockedName}</b>. The account sets the player name.{' '}
                      {onManageAccount && (
                        <button className="link-btn inline" onClick={onManageAccount}>
                          Switch account or sign out
                        </button>
                      )}
                    </>
                  ) : (
                    '3 to 16 characters. Offline profiles use this name in game. Or sign in from the account menu (top right) to use a Microsoft, Ely.by or guest account.'
                  )}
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

            {canCanvas && (
              <button
                className="link-btn"
                onClick={() => setDraft((d) => ({ ...d, skinDataUrl: null, capeId: null }))}
              >
                Remove skin and cape, use the player name instead
              </button>
            )}
            {fileError && <div className="cm-notice red">{fileError}</div>}
            <div className="cm-hint">
              With an uploaded skin or a wardrobe cape, the preview is drawn from the PNG.
              Without either, the launcher loads the skin linked to the player name.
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

      {/* Wardrobe */}
      <div className="panel wardrobe">
        <div className="wardrobe-head">
          <div className="panel-title">Wardrobe · 20 capes with matching skins</div>
          <div className="wardrobe-sub">
            Pick a cape. The matching skin is applied too. In singleplayer, Fabric instances
            show the cape in game when the Justice Wardrobe mod is installed (it is added
            automatically on install).
          </div>
        </div>
        <div className="wardrobe-grid">
          <button
            className={`cape-tile none ${!draft.capeId ? 'on' : ''}`}
            onClick={() => pickCape(null)}
            title="No cape"
          >
            <span className="cape-none">
              <Icon name="x" size={20} />
            </span>
            <b>No cape</b>
            <span>Keep only the skin</span>
          </button>
          {WARDROBE.map((d) => (
            <button
              key={d.id}
              className={`cape-tile ${draft.capeId === d.id ? 'on' : ''}`}
              style={{
                background: `linear-gradient(160deg, ${d.dark} 0%, ${d.dark}cc 45%, ${d.base}44 100%)`,
                borderColor: draft.capeId === d.id ? d.bright : undefined,
              }}
              onClick={() => pickCape(d)}
              title={`${d.name} — ${d.tagline}`}
            >
              <span className="cape-art">
                <CapeThumb id={d.id} />
                <FaceThumb id={d.id} />
              </span>
              <b style={{ color: d.bright }}>{d.name}</b>
              <span>{d.tagline}</span>
              {draft.capeId === d.id && (
                <span className="cape-check">
                  <Icon name="check" size={11} strokeWidth={2.8} />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
