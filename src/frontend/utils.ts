export function showToast(message: string): void {
    document.querySelector(".toast")?.remove();

    const toast = document.createElement("div");

    toast.className = "toast";
    toast.textContent = message;
    toast.setAttribute("role", "status");

    document.body.appendChild(toast);

    setTimeout(() => {
        toast.remove();
    }, 3000);
}