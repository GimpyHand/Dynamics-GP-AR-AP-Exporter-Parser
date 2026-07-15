export type Toast = {
	id: string;
	title: string;
	detail?: string;
};

let toasts = $state<Toast[]>([]);
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function getToasts() {
	return toasts;
}

export function dismissToast(id: string) {
	const timer = timers.get(id);
	if (timer) clearTimeout(timer);
	timers.delete(id);
	toasts = toasts.filter((t) => t.id !== id);
}

export function pushToast(title: string, detail?: string) {
	const id = crypto.randomUUID();
	toasts = [...toasts, { id, title, detail }];
	timers.set(
		id,
		setTimeout(() => dismissToast(id), 5000),
	);
}
