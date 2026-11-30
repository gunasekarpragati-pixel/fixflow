/* ------------------------------------------------------------------ *
 *  FixCall – Web Speech API wrapper                                   *
 * ------------------------------------------------------------------ */
class SpeechManager {
  constructor() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.isSupported = !!SR;
    this.SRClass = SR;
    this.recognition = null;
    this.synthesis = window.speechSynthesis;
    this.lang = 'en-IN';
    this.isListening = false;
    this.failCount = 0;
    this.MAX_FAILS = 2;

    // Pre-load voices (async on some browsers)
    if (this.synthesis) {
      this.synthesis.getVoices();
      this.synthesis.onvoiceschanged = () => { this.synthesis.getVoices(); };
    }
  }

  setLang(lang) {
    this.lang = lang;
  }

  // ----------------------------------------------------------------
  // Speech recognition
  // ----------------------------------------------------------------
  listen(callbacks = {}) {
    if (!this.isSupported) {
      callbacks.onError && callbacks.onError('not_supported');
      return;
    }

    // Always create a fresh instance – some browsers disallow reuse
    const rec = new this.SRClass();
    this.recognition = rec;
    rec.lang = this.lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;

    rec.onstart = () => {
      this.isListening = true;
      callbacks.onStart && callbacks.onStart();
    };

    rec.onresult = (e) => {
      let interim = '', final = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t;
        else interim += t;
      }
      if (interim) callbacks.onInterim && callbacks.onInterim(interim);
      if (final)   {
        this.failCount = 0;
        callbacks.onFinal && callbacks.onFinal(final.trim());
      }
    };

    rec.onerror = (e) => {
      this.isListening = false;
      if (e.error === 'no-speech' || e.error === 'audio-capture') {
        this.failCount++;
        const showFallback = this.failCount >= this.MAX_FAILS;
        callbacks.onNoSpeech && callbacks.onNoSpeech(showFallback);
      } else if (e.error === 'not-allowed') {
        callbacks.onError && callbacks.onError('not_allowed');
      } else {
        callbacks.onError && callbacks.onError(e.error);
      }
    };

    rec.onend = () => {
      this.isListening = false;
      callbacks.onEnd && callbacks.onEnd();
    };

    try { rec.start(); } catch (_) { /* already started */ }
  }

  stop() {
    if (this.recognition) {
      try { this.recognition.stop(); } catch (_) {}
      this.recognition = null;
    }
    this.isListening = false;
  }

  resetFailCount() { this.failCount = 0; }

  // ----------------------------------------------------------------
  // Speech synthesis
  // ----------------------------------------------------------------
  speak(text, lang, onDone) {
    this.synthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang  = lang || this.lang;
    utt.rate  = 0.92;
    utt.pitch = 1.0;
    utt.volume = 1.0;

    // Try to find a matching voice
    const voices = this.synthesis.getVoices();
    const match  = voices.find(v => v.lang === utt.lang)
                || voices.find(v => v.lang.startsWith((utt.lang || 'en').split('-')[0]))
                || null;
    if (match) utt.voice = match;

    utt.onend   = () => onDone && onDone();
    utt.onerror = () => onDone && onDone();

    this.synthesis.speak(utt);
  }

  cancelSpeak() {
    this.synthesis.cancel();
  }
}
