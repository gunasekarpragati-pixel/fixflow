/* ------------------------------------------------------------------ *
 *  FixCall – simulated call flow                                      *
 * ------------------------------------------------------------------ */
class CallSimulator {
  constructor(speechMgr) {
    this.sm = speechMgr;
    this.workers = [];
    this.idx = 0;
    this.job = null;
    this.cb = {};
    this._timer = null;
    this._serverMode = false; // when true, skip mic-based reply listening
  }

  enableServerMode() { this._serverMode = true; }

  // workers: ordered list (primary trade match first)
  // job: { building, room, trade, issueDesc, timeLabel, urgency, scriptOverride? }
  // cb: event callbacks incl. optional onCallingAsync(worker) → Promise
  start(workers, job, cb) {
    this.workers = workers;
    this.idx = 0;
    this.job = job;
    this.cb = cb;
    this._callCurrent();
  }

  _callCurrent() {
    if (this.idx >= this.workers.length) {
      this.cb.onNoOne && this.cb.onNoOne();
      return;
    }
    const w = this.workers[this.idx];
    this.cb.onCalling && this.cb.onCalling(w);

    // Allow caller (app.js) to do async setup (create server call, subscribe SSE)
    // before the script is spoken. The 2-s ring delay happens AFTER setup resolves.
    const setup = this.cb.onCallingAsync
      ? this.cb.onCallingAsync(w)
      : Promise.resolve();

    setup.then(() => {
      setTimeout(() => this._speakScript(w), 2000);
    }).catch(err => {
      console.error('[CallSimulator] onCallingAsync failed:', err);
      setTimeout(() => this._speakScript(w), 2000); // proceed anyway
    });
  }

  _speakScript(w) {
    const script = (this.job.scriptOverride && this.job.scriptOverride[w.name])
      || this._buildScript(w);

    this.cb.onScript && this.cb.onScript(script);

    const clip = this._demoClip(w);
    if (clip) {
      const audio = new Audio(clip);
      audio.onended = () => this._listenForReply(w);
      audio.onerror = () => this._speakFallback(w, script);
      audio.play().catch(() => this._speakFallback(w, script));
      return;
    }

    this._speakFallback(w, script);
  }

  _speakFallback(w, script) {
    const lang = w.language === 'Tamil' ? 'ta-IN' : 'en-IN';
    this.sm.speak(script, lang, () => this._listenForReply(w));
  }

  // Return a pre-recorded clip path if this scenario has one, else null.
  _demoClip(w) {
    const j = this.job;
    if (w.name === 'Ravi' &&
        j.building === 'Adyar' &&
        String(j.room) === '14' &&
        j.trade === 'AC mechanic') {
      return '/audio/Call_Ravi.m4a';
    }
    return null;
  }

  _buildScript(w) {
    const { building, room, issueDesc, trade, timeLabel, urgency } = this.job;
    const isTamil = w.language === 'Tamil';
    const urgStr  = urgency ? (isTamil ? 'Emergency issue. ' : 'This is urgent. ') : '';
    const problem = issueDesc || trade;
    const owner   = (typeof DATA !== 'undefined' && DATA.ownerName) || 'the owner';

    return isTamil
      ? `Vanakkam ${w.name}, naan FixCall pesuren, ${owner} koopittar. ` +
        `${building} building Room ${room} la ${problem} irukku. ` +
        `${urgStr}${timeLabel} vara mudiyuma?`
      : `Hello ${w.name}, this is FixCall calling on behalf of ${owner}. ` +
        `${building} building, Room ${room} — ${problem}. ` +
        `${urgStr}Can you come ${timeLabel}?`;
  }

  _listenForReply(w) {
    this.cb.onListening && this.cb.onListening();

    let countdown = 30;
    this.cb.onTimer && this.cb.onTimer(countdown);

    this._timer = setInterval(() => {
      countdown--;
      this.cb.onTimer && this.cb.onTimer(countdown);
      if (countdown <= 0) {
        this._clearTimer();
        this.sm.stop();
        this._tryNext();
      }
    }, 1000);

    // In server mode the response comes via SSE / resolveFromServer()
    if (this._serverMode) return;

    // Legacy mic-based reply detection (fallback when server mode is off)
    this.sm.listen({
      onInterim: (t) => this.cb.onReplyInterim && this.cb.onReplyInterim(t),
      onFinal:   (t) => {
        this._clearTimer();
        this.cb.onReplyFinal && this.cb.onReplyFinal(t);
        this._parseReply(t, w);
      },
      onNoSpeech: () => { /* timer handles timeout */ },
      onError:    () => { /* buttons are always visible */ }
    });
  }

  // Called by app.js when an SSE event (accepted / declined) arrives
  resolveFromServer(accepted, time, price) {
    this._clearTimer();
    this.sm.stop();
    const w = this.workers[this.idx];
    if (!w) return;
    if (accepted) {
      this.cb.onAccepted && this.cb.onAccepted(w, time, price);
    } else {
      this._tryNext();
    }
  }

  _parseReply(text, w) {
    const lo = text.toLowerCase();
    const yes = ['yes','yeah','ok','okay','sure','will come','coming','aamam',
                 'haan','ha','correct','fine','good','will do','can come',
                 'aa','aama','sari','seri','noted'].some(k => lo.includes(k));
    const no  = ['no','busy','not available','cant',"can't",'illa','nahi',
                 'nope','not today','unable'].some(k => lo.includes(k));

    const tMatch = lo.match(/(\d{1,2})\s*(mani|am|pm|o'?clock|baje)/i)
                || lo.match(/\b(morning|evening|afternoon|noon)\b/i);
    const detectedTime = tMatch ? tMatch[0].trim() : null;

    const pMatch = lo.match(/(?:rs\.?\s*|rupees?\s*)(\d+)/i)
                || lo.match(/(\d+)\s*(?:rs\.?|rupees?)/i)
                || lo.match(/\b(\d{3,5})\b/);
    const price  = pMatch ? (pMatch[1] || pMatch[0]).replace(/\D/g, '') : null;

    this.cb.onReplyFinal && this.cb.onReplyFinal(text);
    if (yes && !no)  this.cb.onAccepted  && this.cb.onAccepted(w, detectedTime, price);
    else if (no)     this._tryNext();
    else             this.cb.onAmbiguous && this.cb.onAmbiguous(w);
  }

  _tryNext() {
    this.idx++;
    if (this.idx < this.workers.length) {
      const next = this.workers[this.idx];
      this.cb.onTryingNext && this.cb.onTryingNext(next);
      setTimeout(() => this._callCurrent(), 1500);
    } else {
      this.cb.onNoOne && this.cb.onNoOne();
    }
  }

  _clearTimer() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  }

  manualAccept(time) {
    this._clearTimer();
    this.sm.stop();
    const w = this.workers[this.idx];
    this.cb.onAccepted && this.cb.onAccepted(w, time, null);
  }

  manualDecline() {
    this._clearTimer();
    this.sm.stop();
    this._tryNext();
  }

  abort() {
    this._clearTimer();
    this.sm.stop();
    this.sm.cancelSpeak();
  }
}
