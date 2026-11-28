// ========================================
// CAMERA SCANNER
// ========================================

interface ScannerControls {
    stop(): void;
}

interface ScannerResult {
    getText(): string;
}

interface BarcodeReader {

    decodeFromConstraints(
        constraints: MediaStreamConstraints,
        video: HTMLVideoElement,
        callback: (
            result: ScannerResult | undefined,
            error: unknown,
            controls: ScannerControls
        ) => void
    ): Promise<ScannerControls>;
}

interface ZXingLibrary {
    BrowserMultiFormatReader: new () => BarcodeReader;
}

// ========================================
// INITIALIZE CAMERA SCANNER
// ========================================

export function initCameraScanner(
    onDetected: (barcode: string) => void
): void {

    const video =
        document.querySelector<HTMLVideoElement>(
            "#barcodeCamera"
        );

    const placeholder =
        document.getElementById("cameraPlaceholder");

    const start =
        document.querySelector<HTMLButtonElement>(
            "#startCameraButton"
        );

    const stop =
        document.querySelector<HTMLButtonElement>(
            "#stopCameraButton"
        );

    const status =
        document.getElementById("cameraStatus");

    if (
        !video ||
        !placeholder ||
        !start ||
        !stop ||
        !status
    ) {
        console.error(
            "Camera scanner elements are missing."
        );

        return;
    }

    const library = (
        window as Window & {
            ZXingBrowser?: ZXingLibrary;
        }
    ).ZXingBrowser;

    if (!library) {

        status.textContent =
            "Barcode scanner library failed to load.";

        start.disabled = true;
        stop.disabled = true;

        return;
    }

    if (
        !window.isSecureContext ||
        !navigator.mediaDevices?.getUserMedia
    ) {

        status.textContent =
            "Camera access requires HTTPS or localhost.";

        start.disabled = true;
        stop.disabled = true;

        return;
    }

    // ========================================
    // VIDEO SETTINGS
    // ========================================

    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;

    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");

    let controls: ScannerControls | null = null;

    let starting = false;
    let running = false;
    let detected = false;
    let session = 0;

    // ========================================
    // UPDATE BUTTONS
    // ========================================

    function updateButtons(): void {

        start!.disabled =
            starting || running;

        stop!.disabled =
            !starting && !running;
    }

    // ========================================
    // RELEASE CAMERA
    // ========================================

    function releaseCamera(): void {

        const stream = video!.srcObject;

        if (stream instanceof MediaStream) {

            stream.getTracks().forEach(track => {
                track.stop();
            });
        }

        video!.pause();
        video!.srcObject = null;
        video!.hidden = true;

        placeholder!.hidden = false;
    }

    // ========================================
    // STOP CAMERA
    // ========================================

    function stopCamera(
        message = "Camera stopped."
    ): void {

        session++;

        running = false;

        try {

            controls?.stop();

        } catch (error) {

            console.warn(
                "Camera shutdown error:",
                error
            );
        }

        controls = null;

        releaseCamera();

        status!.textContent = message;

        updateButtons();
    }

    // ========================================
    // CONFIGURE AUTOFOCUS
    // ========================================

    async function configureFocus(): Promise<void> {

        const stream = video!.srcObject;

        if (!(stream instanceof MediaStream)) {
            return;
        }

        const track = stream.getVideoTracks()[0];

        if (
            !track ||
            typeof track.getCapabilities !== "function"
        ) {
            return;
        }

        try {

            const capabilities =
                track.getCapabilities() as
                    MediaTrackCapabilities & {
                        focusMode?: string[];
                    };

            if (
                capabilities.focusMode?.includes(
                    "continuous"
                )
            ) {

                const focus:
                    MediaTrackConstraintSet & {
                        focusMode: string;
                    } = {
                        focusMode: "continuous"
                    };

                await track.applyConstraints({
                    advanced: [focus]
                });

                console.log(
                    "Continuous autofocus enabled."
                );
            }

            console.log(
                "Camera settings:",
                track.getSettings()
            );

        } catch (error) {

            console.warn(
                "Autofocus is unavailable:",
                error
            );
        }
    }

    // ========================================
    // CAMERA ERROR MESSAGE
    // ========================================

    function getCameraError(
        error: unknown
    ): string {

        const name =
            error instanceof Error
                ? error.name
                : "";

        switch (name) {

            case "NotAllowedError":

                return "Camera permission denied. Please allow camera access.";

            case "NotFoundError":

                return "No camera was found.";

            case "NotReadableError":

                return "Camera may be in use by another application.";

            case "OverconstrainedError":

                return "Requested camera settings are unavailable.";

            case "SecurityError":

                return "Camera access is blocked by browser security.";

            default:

                return "Unable to start the camera. Please try again.";
        }
    }

    // ========================================
    // VALIDATE DETECTED BARCODE
    // ========================================

    function isValidBarcode(
        barcode: string
    ): boolean {

        if (!barcode) {
            return false;
        }

        if (barcode.length > 200) {
            return false;
        }

        if (/[\x00-\x1F\x7F]/.test(barcode)) {
            return false;
        }

        return true;
    }

    // ========================================
    // START CAMERA
    // ========================================

    async function startCamera(): Promise<void> {

        if (starting || running) {
            return;
        }

        const currentSession = ++session;

        starting = true;
        detected = false;

        updateButtons();

        status!.textContent =
            "Requesting camera access...";

        video!.hidden = false;

        placeholder!.hidden = true;

        try {

            const reader =
                new library!.BrowserMultiFormatReader();

            const activeControls =
                await reader.decodeFromConstraints(

                    {
                        audio: false,

                        video: {

                            facingMode: {
                                ideal: "environment"
                            },

                            width: {
                                ideal: 1920
                            },

                            height: {
                                ideal: 1080
                            }
                        }
                    },

                    video!,

                    (
                        result,
                        _error,
                        scannerControls
                    ) => {

                        // Ignore old camera sessions.

                        if (
                            currentSession !== session ||
                            detected
                        ) {
                            return;
                        }

                        // Continue scanning until
                        // ZXing successfully decodes.

                        if (!result) {
                            return;
                        }

                        const barcode =
                            result.getText().trim();

                        if (!isValidBarcode(barcode)) {
                            return;
                        }

                        // Prevent duplicate detection.

                        detected = true;

                        controls = scannerControls;

                        console.log(
                            "Barcode detected:",
                            barcode
                        );

                        // Accept the first valid reading.

                        stopCamera(
                            "Barcode detected. Searching inventory..."
                        );

                        // Submit the actual barcode.

                        try {

                            onDetected(barcode);

                        } catch (error) {

                            console.error(
                                "Barcode processing failed:",
                                error
                            );

                            status!.textContent =
                                "Unable to process barcode. Please scan again.";
                        }
                    }
                );

            // Prevent stopped camera sessions
            // from reopening the scanner.

            if (currentSession !== session) {

                activeControls.stop();

                releaseCamera();

                return;
            }

            controls = activeControls;

            running = true;

            status!.textContent =
                "Position the entire barcode inside the camera frame.";

            await configureFocus();

        } catch (error) {

            if (currentSession === session) {

                stopCamera(
                    getCameraError(error)
                );

                console.error(
                    "Camera scanner error:",
                    error
                );

            } else {

                releaseCamera();
            }

        } finally {

            starting = false;

            updateButtons();
        }
    }

    // ========================================
    // CAMERA BUTTON EVENTS
    // ========================================

    start.addEventListener(
        "click",
        () => {

            void startCamera();
        }
    );

    stop.addEventListener(
        "click",
        () => {

            stopCamera();
        }
    );

    // ========================================
    // STOP WHEN LEAVING SCANNER PAGE
    // ========================================

    document.querySelectorAll<HTMLElement>(
        "[data-page]"
    ).forEach(button => {

        button.addEventListener(
            "click",
            () => {

                if (
                    button.dataset.page !== "scanner" &&
                    (running || starting)
                ) {

                    stopCamera();
                }
            }
        );
    });

    // ========================================
    // STOP WHEN SWITCHING TABS
    // ========================================

    document.addEventListener(
        "visibilitychange",
        () => {

            if (
                document.hidden &&
                (running || starting)
            ) {

                stopCamera();
            }
        }
    );

    // ========================================
    // STOP WHEN LEAVING WEBSITE
    // ========================================

    window.addEventListener(
        "pagehide",
        () => {

            stopCamera();
        }
    );

    // ========================================
    // SCANNER READY
    // ========================================

    status.textContent =
        "Click Start Camera to scan a barcode.";

    updateButtons();

    console.log(
        "Camera scanner initialized successfully."
    );
}