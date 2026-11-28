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

const scannerWindow = window as Window & {

    ZXingBrowser?: ZXingLibrary;
};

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

    const startButton =
        document.querySelector<HTMLButtonElement>(
            "#startCameraButton"
        );

    const stopButton =
        document.querySelector<HTMLButtonElement>(
            "#stopCameraButton"
        );

    const status =
        document.getElementById("cameraStatus");

    if (
        !video ||
        !placeholder ||
        !startButton ||
        !stopButton ||
        !status
    ) {

        console.error(
            "Camera scanner elements are missing."
        );

        return;
    }

    const library = scannerWindow.ZXingBrowser;

    if (!library) {

        status.textContent =
            "Barcode scanner library failed to load.";

        return;
    }

    if (
        !window.isSecureContext ||
        !navigator.mediaDevices?.getUserMedia
    ) {

        status.textContent =
            "Camera access requires HTTPS or localhost.";

        return;
    }

    const reader =
        new library.BrowserMultiFormatReader();

    let controls: ScannerControls | null = null;

    let running = false;

    let starting = false;

    let sessionId = 0;

    // ========================================
    // UPDATE CAMERA BUTTONS
    // ========================================

    function updateButtons(): void {

        startButton!.disabled =
            running || starting;

        stopButton!.disabled =
            !running && !starting;
    }

    // ========================================
    // RELEASE CAMERA STREAM
    // ========================================

    function releaseStream(): void {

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

        sessionId++;

        running = false;

        try {

            controls?.stop();

        } catch (error) {

            console.error(
                "Camera shutdown error:",
                error
            );
        }

        controls = null;

        releaseStream();

        status!.textContent = message;

        updateButtons();
    }

    // ========================================
    // CAMERA ERROR HANDLING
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

                return "Camera permission denied. Allow camera access in your browser settings.";

            case "NotFoundError":

                return "No camera was detected on this device.";

            case "NotReadableError":

                return "The camera may be in use by another application.";

            case "OverconstrainedError":

                return "The requested camera is unavailable.";

            case "SecurityError":

                return "Camera access is blocked by browser security settings.";

            default:

                return "Unable to start the camera. Please try again.";
        }
    }

    // ========================================
    // START CAMERA
    // ========================================

    async function startCamera(): Promise<void> {

        if (running || starting) {

            return;
        }

        const currentSession = ++sessionId;

        starting = true;

        updateButtons();

        status!.textContent =
            "Requesting camera access...";

        try {

            video!.hidden = false;

            placeholder!.hidden = true;

            const scannerControls =
                await reader.decodeFromConstraints(

                    {
                        audio: false,

                        video: {

                            facingMode: {
                                ideal: "environment"
                            },

                            width: {
                                ideal: 1280
                            },

                            height: {
                                ideal: 720
                            }
                        }
                    },

                    video!,

                    (
                        result,
                        _error,
                        activeControls
                    ) => {

                        if (
                            currentSession !== sessionId
                        ) {

                            return;
                        }

                        if (!result) {

                            return;
                        }

                        const barcode =
                            result.getText().trim();

                        if (!barcode) {

                            return;
                        }

                        controls = activeControls;

                        stopCamera(
                            "Barcode detected successfully."
                        );

                        onDetected(barcode);
                    }
                );

            // Prevent an old camera request
            // from reopening a stopped scanner.

            if (
                currentSession !== sessionId
            ) {

                scannerControls.stop();

                releaseStream();

                return;
            }

            controls = scannerControls;

            running = true;

            status!.textContent =
                "Position the barcode inside the camera frame.";

        } catch (error) {

            if (
                currentSession === sessionId
            ) {

                stopCamera(
                    getCameraError(error)
                );

                console.error(
                    "Camera scanner error:",
                    error
                );
            }

        } finally {

            starting = false;

            updateButtons();
        }
    }

    // ========================================
    // CAMERA BUTTON EVENTS
    // ========================================

    startButton.addEventListener(
        "click",
        () => {

            void startCamera();
        }
    );

    stopButton.addEventListener(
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

        button.addEventListener("click", () => {

            if (
                button.dataset.page !== "scanner" &&
                (running || starting)
            ) {

                stopCamera();
            }
        });
    });

    // Stop when switching browser tabs.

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

    // Stop when closing or leaving the website.

    window.addEventListener(
        "pagehide",
        () => {

            stopCamera();
        }
    );

    // ========================================
    // CAMERA READY
    // ========================================

    status.textContent =
        "Click Start Camera to scan a barcode.";

    updateButtons();

    console.log(
        "Camera Scanner initialized successfully."
    );
}