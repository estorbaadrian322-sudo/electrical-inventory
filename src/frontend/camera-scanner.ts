interface ScannerControls { stop(): void; }
interface ScannerResult { getText(): string; }
interface BarcodeReader {
    decodeFromConstraints(constraints: MediaStreamConstraints, video: HTMLVideoElement,
        callback: (result: ScannerResult | undefined, error: unknown, controls: ScannerControls) => void): Promise<ScannerControls>;
}
interface ZXingLibrary { BrowserMultiFormatReader: new () => BarcodeReader; }

export function initCameraScanner(onDetected: (barcode: string) => void): void {
    const video = document.querySelector<HTMLVideoElement>("#barcodeCamera");
    const placeholder = document.getElementById("cameraPlaceholder");
    const start = document.querySelector<HTMLButtonElement>("#startCameraButton");
    const stop = document.querySelector<HTMLButtonElement>("#stopCameraButton");
    const status = document.getElementById("cameraStatus");
    if (!video || !placeholder || !start || !stop || !status) return;
    const library = (window as Window & { ZXingBrowser?: ZXingLibrary }).ZXingBrowser;
    if (!library || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        status.textContent = !library ? "Barcode scanner library failed to load." : "Camera access requires HTTPS or localhost.";
        start.disabled = true; stop.disabled = true; return;
    }
    video.autoplay = true; video.muted = true; video.playsInline = true;
    let controls: ScannerControls | null = null;
    let starting = false, running = false, session = 0;
    let last = "", count = 0, lastTime = 0;
    const update = () => { start.disabled = starting || running; stop.disabled = !starting && !running; };
    const release = () => {
        const stream = video.srcObject;
        if (stream instanceof MediaStream) stream.getTracks().forEach(track => track.stop());
        video.pause(); video.srcObject = null; video.hidden = true; placeholder.hidden = false;
    };
    const halt = (message = "Camera stopped.") => {
        session++; running = false;
        try { controls?.stop(); } catch (error) { console.warn(error); }
        controls = null; release(); status.textContent = message; update();
    };
    async function focusCamera(): Promise<void> {
        const stream = video!.srcObject;
        if (!(stream instanceof MediaStream)) return;
        const track = stream.getVideoTracks()[0];
        if (!track || !track.getCapabilities) return;
        try {
            const caps = track.getCapabilities() as MediaTrackCapabilities & { focusMode?: string[] };
            if (caps.focusMode?.includes("continuous")) {
                const focus: MediaTrackConstraintSet & { focusMode: string } = { focusMode: "continuous" };
                await track.applyConstraints({ advanced: [focus] });
            }
        } catch (error) { console.warn("Autofocus unavailable", error); }
    }
    async function open(): Promise<void> {
        if (starting || running) return;
        const id = ++session;
        starting = true; last = ""; count = 0; lastTime = 0; update();
        status!.textContent = "Requesting camera access...";
        video!.hidden = false; placeholder!.hidden = true;
        try {
            const reader = new library!.BrowserMultiFormatReader();
            const active = await reader.decodeFromConstraints({ audio: false, video: {
                facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 }
            } }, video!, (result, _error, current) => {
                if (id !== session || !result) return;
                const value = result.getText().trim();
                if (!value || value.length > 200 || /[\x00-\x1F\x7F]/.test(value)) return;
                const now = Date.now();
                count = value === last && now - lastTime <= 3000 ? count + 1 : 1;
                last = value; lastTime = now;
                if (count < 2) { status!.textContent = "Barcode detected. Hold steady..."; return; }
                controls = current;
                halt("Barcode confirmed. Searching inventory...");
                onDetected(value);
            });
            if (id !== session) { active.stop(); release(); return; }
            controls = active; running = true;
            status!.textContent = "Align the entire barcode and its white margins inside the camera frame.";
            await focusCamera();
        } catch (error) {
            if (id === session) {
                const name = error instanceof Error ? error.name : "";
                halt(name === "NotAllowedError" ? "Camera permission denied." : name === "NotFoundError" ? "No camera found." : name === "NotReadableError" ? "Camera may be in use by another application." : "Unable to start camera. Please try again.");
                console.error(error);
            } else release();
        } finally { starting = false; update(); }
    }
    start.addEventListener("click", () => { void open(); });
    stop.addEventListener("click", () => halt());
    document.querySelectorAll<HTMLElement>("[data-page]").forEach(button => button.addEventListener("click", () => {
        if (button.dataset.page !== "scanner" && (running || starting)) halt();
    }));
    document.addEventListener("visibilitychange", () => { if (document.hidden && (running || starting)) halt(); });
    window.addEventListener("pagehide", () => halt());
    status.textContent = "Click Start Camera to scan a barcode."; update();
}
