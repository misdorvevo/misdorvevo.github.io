'use client';

import { useState, useEffect, useRef } from 'react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { collection, addDoc } from 'firebase/firestore';
import { storage, db, auth } from '@/lib/firebase';
import { useRouter } from 'next/navigation';
import { onAuthStateChanged, type User } from 'firebase/auth';
import Link from 'next/link';

interface FileMetadata {
  id: number;
  file: File;
  name: string;
  genre: string;
  type: 'loop' | 'one-shot';
  key: string;
  keyMode: string;
  bpm: string;
  emotions: string[];
  instrument?: string;
}

const GENRE_OPTIONS = ['Electronic', 'Hip-Hop', 'Ambient', 'Techno', 'House', 'Experimental', 'Pop', 'Other'];
const EMOTION_OPTIONS = ['Dark', 'Bright', 'Energetic', 'Calm', 'Aggressive', 'Peaceful', 'Uplifting', 'Melancholic'];
const KEY_OPTIONS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const INSTRUMENT_OPTIONS = [
  'Sample', 'Synthesizer', 'Keys and Piano', 'Noise', 'Drums', 'Percussion', 'Bass', 'Guitar', 'Strings', 'Brass', 'Woodwinds', 'Vocal', 'FX', 'Pluck', 'Pad', 'Lead', 'Arp', 'Bell', 'Mallet', 'Organ', 'Accordion', 'Flute', 'Saxophone', 'Trumpet', 'Violin', 'Cello', 'Clarinet', 'Oboe', 'Harp', 'Kalimba', 'Steel Drum', '808', 'Kick', 'Snare', 'Hi-Hat', 'Clap', 'Rim', 'Tom', 'Cymbal', 'Shaker', 'Tambourine', 'Other'
];
const MAX_FILE_SIZE = 100 * 1024 * 1024;
const fieldClass = 'w-full rounded-xl border border-gray-700 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-gray-500 focus:border-brand-400';
const labelClass = 'mb-2 block text-sm font-semibold text-gray-200';

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Upload() {
  const [fileMetadata, setFileMetadata] = useState<FileMetadata[]>([]);
  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [packName, setPackName] = useState('');
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [newPackId, setNewPackId] = useState<string | null>(null);
  const [fileError, setFileError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploadStatus, setUploadStatus] = useState('');
  const [dragging, setDragging] = useState(false);
  const nextFileId = useRef(0);
  const router = useRouter();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        router.push('/login');
      } else {
        setUser(user);
      }
    });
    return () => unsubscribe();
  }, [router]);

  useEffect(() => () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/') || file.size >= MAX_FILE_SIZE) {
        setUploadError('Choose an image smaller than 100 MB for your cover.');
        e.target.value = '';
        return;
      }
      setUploadError('');
      setCoverImage(file);
      setImagePreview(URL.createObjectURL(file));
    }
    e.target.value = '';
  };

  const addFiles = (files: FileList | File[]) => {
    if (uploading) return;
    const selected = Array.from(files);
    const rejected = selected.filter(file => !file.type.startsWith('audio/') || file.size >= MAX_FILE_SIZE);
    const accepted = selected.filter(file => file.type.startsWith('audio/') && file.size < MAX_FILE_SIZE);
    setFileError(rejected.length ? `Could not add ${rejected.map(file => file.name).join(', ')}. Choose audio files smaller than 100 MB.` : '');
    if (accepted.length) {
      const newMetadata: FileMetadata[] = accepted.map(file => ({
        id: nextFileId.current++,
        file,
        name: file.name.replace(/\.[^/.]+$/, ''),
        genre: '',
        type: 'one-shot',
        key: '',
        keyMode: '',
        bpm: '',
        emotions: [],
        instrument: '',
      }));
      setFileMetadata(prev => [...prev, ...newMetadata]);
    }
  };

  const handleFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addFiles(e.target.files);
    e.target.value = '';
  };

  const updateFileMetadata = <K extends keyof FileMetadata>(index: number, field: K, value: FileMetadata[K]) => {
    setFileMetadata(prev => prev.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };

  const toggleEmotion = (index: number, emotion: string) => {
    setFileMetadata(prev => prev.map((item, i) => i !== index ? item : {
      ...item,
      emotions: item.emotions.includes(emotion) ? item.emotions.filter(value => value !== emotion) : [...item.emotions, emotion],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fileMetadata.length === 0 || !user) return;

    setUploadError('');
    setUploading(true);
    try {
      const uploadedFiles: (Omit<FileMetadata, 'file' | 'id'> & { url: string })[] = [];
      let coverImageUrl = '';

      if (coverImage) {
        setUploadStatus('Uploading cover image...');
        const imageRef = ref(storage, `packs/${user.uid}/${Date.now()}_cover_${coverImage.name}`);
        await uploadBytes(imageRef, coverImage);
        coverImageUrl = await getDownloadURL(imageRef);
      }

      for (let i = 0; i < fileMetadata.length; i++) {
        setUploadStatus(`Uploading sample ${i + 1} of ${fileMetadata.length}...`);
        const metadata = fileMetadata[i];
        const storageRef = ref(storage, `samples/${user.uid}/${Date.now()}_${metadata.file.name}`);
        await uploadBytes(storageRef, metadata.file);
        const downloadURL = await getDownloadURL(storageRef);
        uploadedFiles.push({
          name: metadata.name,
          url: downloadURL,
          genre: metadata.genre,
          type: metadata.type,
          key: metadata.key,
          keyMode: metadata.keyMode,
          bpm: metadata.type === 'loop' ? metadata.bpm : '',
          emotions: metadata.emotions,
          instrument: metadata.instrument || '',
        });
      }

      setUploadStatus('Publishing your pack...');
      const docRef = await addDoc(collection(db, 'samplePacks'), {
        name: packName,
        description,
        files: uploadedFiles,
        coverImage: coverImageUrl,
        uploaderUid: user.uid,
        uploaderName: user.displayName,
        createdAt: new Date(),
        likes: [],
      });

      setNewPackId(docRef.id);
    } catch (error) {
      console.error('Upload failed:', error);
      setUploadError('Upload failed. Please check your connection and try again.');
    } finally {
      setUploading(false);
      setUploadStatus('');
    }
  };

  if (!user) {
    return (
      <main className="flex-1 py-8 px-6">
        <div className="text-center">Please log in to upload samples.</div>
      </main>
    );
  }

  if (newPackId) {
    return (
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="hero-panel w-full max-w-xl rounded-3xl p-8 text-center sm:p-12">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-400/30 bg-brand-500/15 text-3xl text-brand-300" aria-hidden="true">✓</div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-300">Upload complete</p>
          <h1 className="mt-3 text-4xl font-bold text-white">Your sounds are live.</h1>
          <p className="mt-4 text-gray-300">Your sample pack is ready for the community to discover.</p>
          <Link href={`/packs/${newPackId}`} className="mt-8 inline-flex items-center gap-2 rounded-full bg-brand-400 px-7 py-3.5 text-sm font-bold text-black shadow-lg shadow-brand-500/20 transition hover:bg-brand-300">
            View your pack <span aria-hidden="true">→</span>
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
      <div className="mx-auto max-w-6xl">
        <div className="mb-9 max-w-2xl">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.22em] text-brand-400">For the community</p>
          <h1 className="text-4xl font-bold text-white sm:text-5xl">Drop your sounds.</h1>
          <p className="mt-4 text-base leading-relaxed text-gray-400">Give your pack a name, add your samples, and make something worth sharing.</p>
        </div>

        <form onSubmit={handleSubmit} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <fieldset disabled={uploading} className="min-w-0 space-y-6">
            <section className="rounded-3xl border border-gray-800 bg-gray-900/80 p-5 shadow-xl shadow-black/10 sm:p-7">
              <div className="mb-7 flex items-start gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-500/25 bg-brand-500/10 text-sm font-bold text-brand-300">01</span>
                <div>
                  <h2 className="text-xl font-bold text-white">Pack details</h2>
                  <p className="mt-1 text-sm text-gray-400">Give your sounds a little personality.</p>
                </div>
              </div>
              <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_180px]">
                <div className="space-y-5">
                  <div>
                    <label htmlFor="packName" className={labelClass}>Pack name <span className="text-brand-400">*</span></label>
                    <input id="packName" value={packName} onChange={(e) => setPackName(e.target.value)} placeholder="e.g. Midnight drum kit" className={fieldClass} required />
                  </div>
                  <div>
                    <label htmlFor="description" className={labelClass}>Description <span className="font-normal text-gray-500">· Optional</span></label>
                    <textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What kind of sounds are inside?" rows={4} className={`${fieldClass} resize-y`} />
                  </div>
                </div>
                <div>
                  <span className={labelClass}>Cover art <span className="font-normal text-gray-500">· Optional</span></span>
                  <label htmlFor="coverImage" className="group relative flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gray-600 bg-black/30 text-center transition hover:border-brand-400 hover:bg-brand-500/5 focus-within:ring-2 focus-within:ring-brand-400">
                    {imagePreview ? (
                      // Local object URLs cannot use Next.js image optimization.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={imagePreview} alt="Cover preview" className="h-full w-full object-cover" />
                    ) : (
                      <>
                        <svg aria-hidden="true" className="mb-3 h-8 w-8 text-brand-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m4 17 5-5 4 4 2-2 5 5" /></svg>
                        <span className="text-sm font-semibold text-gray-200">Add cover art</span>
                        <span className="mt-1 text-xs text-gray-500">Choose an image</span>
                      </>
                    )}
                    <input id="coverImage" type="file" accept="image/*" onChange={handleImageChange} className="sr-only" />
                  </label>
                  {imagePreview && (
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                      <label htmlFor="coverImage" className="cursor-pointer font-semibold text-brand-300 hover:text-brand-200">Change</label>
                      <button type="button" onClick={() => { setCoverImage(null); setImagePreview(''); }} className="text-gray-400 hover:text-white">Remove</button>
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-gray-800 bg-gray-900/80 p-5 shadow-xl shadow-black/10 sm:p-7">
              <div className="mb-7 flex items-start gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-500/25 bg-brand-500/10 text-sm font-bold text-brand-300">02</span>
                <div>
                  <h2 className="text-xl font-bold text-white">Add your samples</h2>
                  <p className="mt-1 text-sm text-gray-400">Bring the loops and one-shots you want to share.</p>
                </div>
              </div>
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
                onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
                className={`rounded-2xl border border-dashed p-6 text-center transition sm:p-8 ${dragging ? 'border-brand-400 bg-brand-500/15' : 'border-gray-600 bg-black/20 hover:border-brand-500/60'}`}
              >
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-500/20 bg-brand-500/10 text-brand-300">
                  <svg aria-hidden="true" className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4m-4 4 4-4 4 4" /><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>
                </div>
                <p className="font-semibold text-white">Drop audio files here</p>
                <p className="mt-1 text-sm text-gray-400">or choose files from your device</p>
                <label htmlFor="files" className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-full border border-gray-600 bg-gray-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:border-brand-400 hover:bg-gray-700 focus-within:ring-2 focus-within:ring-brand-400">
                  <span aria-hidden="true">+</span> Choose audio files
                  <input id="files" type="file" multiple accept="audio/*" onChange={handleFilesChange} className="sr-only" />
                </label>
                <p className="mt-4 text-xs text-gray-500">Audio files under 100 MB each · Add multiple files at once</p>
              </div>
              {fileError && <p role="alert" className="mt-3 text-sm text-red-400">{fileError}</p>}

              {fileMetadata.length > 0 && (
                <div className="mt-7">
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-bold text-white">Your samples <span className="ml-1 text-brand-300">{fileMetadata.length}</span></h3>
                    <p className="text-xs text-gray-400">Open a sample to edit its details and tags</p>
                  </div>
                  <div className="space-y-3">
                    {fileMetadata.map((metadata, index) => (
                      <div key={metadata.id} className="overflow-hidden rounded-2xl border border-gray-700 bg-black/25">
                        <details className="group">
                          <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-300" aria-hidden="true">♪</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-white">{metadata.name || metadata.file.name}</span>
                              <span className="mt-1 block text-xs text-gray-400">{formatFileSize(metadata.file.size)} · {metadata.type === 'loop' ? 'Loop' : 'One-shot'}</span>
                            </span>
                            <span className="text-xs font-semibold text-brand-300">Edit details</span>
                            <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-400 transition group-open:rotate-180" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m5 7.5 5 5 5-5" /></svg>
                          </summary>
                          <div className="space-y-5 border-t border-gray-800 p-4 sm:p-5">
                            <div>
                              <label htmlFor={`name-${metadata.id}`} className={labelClass}>Sample name</label>
                              <input id={`name-${metadata.id}`} value={metadata.name} onChange={(e) => updateFileMetadata(index, 'name', e.target.value)} className={fieldClass} />
                            </div>
                            <fieldset>
                              <legend className={labelClass}>Sample type</legend>
                              <div className="grid grid-cols-2 gap-2">
                                {(['one-shot', 'loop'] as const).map(type => (
                                  <label key={type} className={`cursor-pointer rounded-xl border px-4 py-3 text-center text-sm font-semibold transition focus-within:ring-2 focus-within:ring-brand-400 ${metadata.type === type ? 'border-brand-400 bg-brand-500/15 text-brand-200' : 'border-gray-700 bg-gray-900 text-gray-400 hover:border-gray-500'}`}>
                                    <input type="radio" name={`type-${metadata.id}`} value={type} checked={metadata.type === type} onChange={() => updateFileMetadata(index, 'type', type)} className="sr-only" />
                                    {type === 'loop' ? 'Loop' : 'One-shot'}
                                  </label>
                                ))}
                              </div>
                            </fieldset>
                            <div className="grid gap-4 sm:grid-cols-2">
                              <div>
                                <label htmlFor={`genre-${metadata.id}`} className={labelClass}>Genre</label>
                                <select id={`genre-${metadata.id}`} value={metadata.genre} onChange={(e) => updateFileMetadata(index, 'genre', e.target.value)} className={fieldClass}>
                                  <option value="">Select a genre</option>
                                  {GENRE_OPTIONS.map(value => <option key={value} value={value}>{value}</option>)}
                                </select>
                              </div>
                              <div>
                                <label htmlFor={`instrument-${metadata.id}`} className={labelClass}>Instrument</label>
                                <select id={`instrument-${metadata.id}`} value={metadata.instrument} onChange={(e) => updateFileMetadata(index, 'instrument', e.target.value)} className={fieldClass}>
                                  <option value="">Select an instrument</option>
                                  {INSTRUMENT_OPTIONS.map(value => <option key={value} value={value}>{value}</option>)}
                                </select>
                              </div>
                              {metadata.type === 'loop' && (
                                <div>
                                  <label htmlFor={`bpm-${metadata.id}`} className={labelClass}>BPM</label>
                                  <input id={`bpm-${metadata.id}`} type="number" value={metadata.bpm} onChange={(e) => updateFileMetadata(index, 'bpm', e.target.value)} placeholder="e.g. 120" className={fieldClass} />
                                </div>
                              )}
                            </div>
                            <div className="grid gap-4 sm:grid-cols-2">
                              <div>
                                <label htmlFor={`key-${metadata.id}`} className={labelClass}>Key</label>
                                <select id={`key-${metadata.id}`} value={metadata.key} onChange={(e) => updateFileMetadata(index, 'key', e.target.value)} className={fieldClass}>
                                  <option value="">Select a key</option>
                                  {KEY_OPTIONS.map(value => <option key={value} value={value}>{value}</option>)}
                                </select>
                              </div>
                              <div>
                                <label htmlFor={`keyMode-${metadata.id}`} className={labelClass}>Key mode</label>
                                <select id={`keyMode-${metadata.id}`} value={metadata.keyMode} onChange={(e) => updateFileMetadata(index, 'keyMode', e.target.value)} className={fieldClass}>
                                  <option value="">Select a mode</option>
                                  <option value="Major">Major</option>
                                  <option value="Minor">Minor</option>
                                </select>
                              </div>
                            </div>
                            <div>
                              <p className={labelClass}>Mood <span className="font-normal text-gray-500">· Choose any</span></p>
                              <div className="flex flex-wrap gap-2">
                                {EMOTION_OPTIONS.map(emotion => (
                                  <button key={emotion} type="button" aria-pressed={metadata.emotions.includes(emotion)} onClick={() => toggleEmotion(index, emotion)} className={`rounded-full border px-3.5 py-2 text-xs font-semibold ${metadata.emotions.includes(emotion) ? 'border-brand-400 bg-brand-500/20 text-brand-200' : 'border-gray-700 text-gray-400 hover:border-gray-500 hover:text-white'}`}>
                                    {emotion}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <button type="button" onClick={() => setFileMetadata(prev => prev.filter(item => item.id !== metadata.id))} className="rounded-lg px-1 py-1 text-sm font-semibold text-red-400 hover:text-red-300">Remove sample</button>
                          </div>
                        </details>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </fieldset>

          <aside className="lg:sticky lg:top-28">
            <div className="overflow-hidden rounded-3xl border border-brand-500/20 bg-gray-900/90 p-6 shadow-xl shadow-black/20">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-400">Ready to share</p>
              <h2 className="mt-2 text-xl font-bold text-white">Your pack</h2>
              <div className="mt-6 flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-brand-400/20 bg-gradient-to-br from-brand-700 to-brand-950 text-2xl text-brand-200">
                  {imagePreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imagePreview} alt="" className="h-full w-full object-cover" />
                  ) : <span aria-hidden="true">♪</span>}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">{packName.trim() || 'Untitled pack'}</p>
                  <p className="mt-1 text-sm text-gray-400">{fileMetadata.length} {fileMetadata.length === 1 ? 'sample' : 'samples'}</p>
                </div>
              </div>
              <div className="mt-6 space-y-3 border-t border-gray-800 pt-5 text-sm text-gray-400">
                <p className="flex items-center justify-between gap-3"><span>Pack name</span><span className={packName.trim() ? 'text-brand-300' : 'text-gray-500'}>{packName.trim() ? 'Added' : 'Required'}</span></p>
                <p className="flex items-center justify-between gap-3"><span>Audio files</span><span className={fileMetadata.length ? 'text-brand-300' : 'text-gray-500'}>{fileMetadata.length ? 'Added' : 'Required'}</span></p>
                <p className="flex items-center justify-between gap-3"><span>Cover art</span><span className="text-gray-500">{coverImage ? 'Added' : 'Optional'}</span></p>
              </div>
              <p className="mt-6 text-xs leading-relaxed text-gray-400">Only upload sounds you own or have the right to share under the Co-Drop sample license.</p>
              {uploadError && <p role="alert" className="mt-4 text-sm text-red-400">{uploadError}</p>}
              <button type="submit" disabled={uploading || fileMetadata.length === 0} className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-brand-400 px-5 py-3.5 text-sm font-bold text-black shadow-lg shadow-brand-500/15 hover:bg-brand-300 disabled:opacity-40">
                {uploading ? 'Uploading...' : 'Publish pack'} {!uploading && <span aria-hidden="true">→</span>}
              </button>
              {uploading && <p role="status" className="mt-3 text-center text-xs text-gray-400">{uploadStatus}</p>}
            </div>
          </aside>
        </form>
      </div>
    </main>
  );
}
