# Build (PowerShell):
# py -m PyInstaller --onefile --windowed --name "GP Export Extraction" --icon "icon.ico" \
#   --hidden-import AR_Files --hidden-import AP_Files \
#   --add-data "icon.ico;." --add-data "icon.png;." --add-data "dancing.gif;." main.py
# Or use the spec: py -m PyInstaller "GP Export Extraction.spec"

import threading
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import os
import sys
import runpy

APP_TITLE = "GP Export Extraction"


def resource_path(relative_path: str) -> str:
    """Get absolute path to resource, works for dev and for PyInstaller.
    PyInstaller creates a temp folder and stores path in _MEIPASS.
    """
    try:
        base_path = sys._MEIPASS  # type: ignore[attr-defined]
    except Exception:
        base_path = os.path.abspath(os.path.dirname(__file__))
    return os.path.join(base_path, relative_path)


class GPExportApp(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title(APP_TITLE)
        # Try to set window icon: prefer PNG via iconphoto (works on Tk 8.6+, incl. Windows),
        # fallback to ICO via iconbitmap if PNG fails or is unavailable.
        try:
            icon_png_path = resource_path("icon.png")
            if os.path.exists(icon_png_path):
                self._icon_img = tk.PhotoImage(file=icon_png_path)  # keep reference
                self.iconphoto(True, self._icon_img)
            else:
                raise FileNotFoundError(icon_png_path)
        except Exception:
            try:
                self.iconbitmap(resource_path("icon.ico"))
            except Exception:
                pass
        self.resizable(False, False)
        self._center_window(320, 130)

        # Selection variables
        self.mode_var = tk.StringVar(value="AR")  # "AR" or "AP"
        self.selected_pdf = None

        # Keep references for animated GIF to avoid GC
        self._gif_frames = []
        self._gif_durations = []  # ms per frame
        self._gif_anim_after_id = None

        # Build UI
        self._build_widgets()

    def _center_window(self, w, h):
        self.update_idletasks()
        sw = self.winfo_screenwidth()
        sh = self.winfo_screenheight()
        x = int((sw - w) / 2)
        y = int((sh - h) / 2)
        self.geometry(f"{w}x{h}+{x}+{y}")

    def _build_widgets(self):
        pad = 12
        frm = ttk.Frame(self, padding=pad)
        frm.pack(fill=tk.BOTH, expand=True)

        title_lbl = ttk.Label(frm, text=APP_TITLE, font=("Segoe UI", 12, "bold"))
        title_lbl.pack(pady=(0, pad))

        # Radio buttons
        radios = ttk.Frame(frm)
        radios.pack(pady=(0, pad))
        ttk.Radiobutton(radios, text="AR File", value="AR", variable=self.mode_var).pack(side=tk.LEFT, padx=8)
        ttk.Radiobutton(radios, text="AP File", value="AP", variable=self.mode_var).pack(side=tk.LEFT, padx=8)

        # Select button
        self.select_btn = ttk.Button(frm, text="Select PDF", command=self.on_select_pdf)
        self.select_btn.pack(pady=(0, pad))

        # Status label (optional)
        self.status_var = tk.StringVar(value="")
        self.status_lbl = ttk.Label(frm, textvariable=self.status_var)
        self.status_lbl.pack()

    def on_select_pdf(self):
        # Ask for a PDF file
        filetypes = [("PDF files", "*.pdf"), ("All files", "*.*")]
        initial_dir = os.path.expanduser("~")
        path = filedialog.askopenfilename(title="Select PDF", filetypes=filetypes, initialdir=initial_dir)
        if not path:
            return
        self.selected_pdf = path
        # Kick off processing
        self._run_processing()

    def _run_processing(self):
        if not self.selected_pdf:
            messagebox.showwarning(APP_TITLE, "Please select a PDF file.")
            return
        mode = self.mode_var.get()
        if mode not in ("AR", "AP"):
            messagebox.showwarning(APP_TITLE, "Please choose AR File or AP File.")
            return

        # Show modal "Running..."
        running_dialog = tk.Toplevel(self)
        running_dialog.title("")
        running_dialog.transient(self)
        running_dialog.grab_set()
        running_dialog.resizable(False, False)
        lbl = ttk.Label(running_dialog, text="Running...")
        lbl.pack(padx=30, pady=20)
        self._center_child(running_dialog)
        self.update_idletasks()

        # Disable main button while running
        self.select_btn.state(["disabled"]) 

        result_holder = {"result": None, "error": None}

        def worker():
            try:
                module_name = "AR_Files" if mode == "AR" else "AP_Files"
                # Temporarily set sys.argv for the module to consume the PDF path
                old_argv = sys.argv[:]
                try:
                    sys.argv = [module_name, self.selected_pdf]
                    # Run the module as if it were __main__ and capture its globals
                    globs = runpy.run_module(module_name, run_name="__main__")
                    # Prefer an explicit 'result' dict if present
                    res = globs.get("result", None)
                    result_holder["result"] = res
                finally:
                    sys.argv = old_argv
            except Exception as e:
                result_holder["error"] = str(e)
            finally:
                # Back to main thread to update UI
                self.after(0, lambda: self._on_processing_done(running_dialog, result_holder))

        threading.Thread(target=worker, daemon=True).start()

    def _center_child(self, win):
        self.update_idletasks()
        w = win.winfo_reqwidth()
        h = win.winfo_reqheight()
        x = self.winfo_rootx() + (self.winfo_width() - w) // 2
        y = self.winfo_rooty() + (self.winfo_height() - h) // 2
        win.geometry(f"+{x}+{y}")

    def _show_rows_exported_dialog(self, rows_text: str):
        # Create a modal dialog that shows the rows exported message along with dancing.gif
        dlg = tk.Toplevel(self)
        dlg.title(APP_TITLE)
        dlg.transient(self)
        dlg.grab_set()
        dlg.resizable(False, False)

        frm = ttk.Frame(dlg, padding=12)
        frm.pack(fill=tk.BOTH, expand=True)

        # Message label
        msg = ttk.Label(frm, text=f"Rows exported: {rows_text}", font=("Segoe UI", 10, "bold"))
        msg.pack(pady=(0, 8))

        # Load GIF frames - prefer Pillow for accurate colors; fallback to Tk PhotoImage
        gif_path = resource_path("dancing.gif")
        self._gif_frames = []
        self._gif_durations = []
        try:
            try:
                from PIL import Image, ImageTk, ImageSequence  # type: ignore
                pil_im = Image.open(gif_path)
                frames = []
                durations = []
                for frame in ImageSequence.Iterator(pil_im):
                    # Ensure full RGBA to preserve colors
                    rgba = frame.convert("RGBA")
                    frames.append(ImageTk.PhotoImage(rgba))
                    durations.append(int(frame.info.get("duration", 100)))
                if frames:
                    self._gif_frames = frames
                    # Normalize zero durations to 100ms to avoid super fast playback
                    self._gif_durations = [d if d and d > 0 else 100 for d in durations]
                else:
                    raise RuntimeError("No frames decoded via PIL")
            except Exception:
                # Fallback to Tk native loader
                i = 0
                while True:
                    try:
                        frame = tk.PhotoImage(file=gif_path, format=f"gif -index {i}")
                        self._gif_frames.append(frame)
                        self._gif_durations.append(100)
                        i += 1
                    except Exception:
                        break
                if not self._gif_frames:
                    # Fallback to single image load (still handles static gif)
                    self._gif_frames.append(tk.PhotoImage(file=gif_path))
                    self._gif_durations.append(100)
        except Exception:
            # If gif not found or failed to load, don't block dialog; just skip image
            self._gif_frames = []
            self._gif_durations = []

        # Image label
        img_label = ttk.Label(frm)
        img_label.pack(pady=(0, 8))

        # Animation function
        def animate(idx=0):
            if not self._gif_frames:
                return
            try:
                img_label.configure(image=self._gif_frames[idx])
            except Exception:
                return
            next_idx = (idx + 1) % len(self._gif_frames)
            delay = 100
            try:
                if self._gif_durations and 0 <= idx < len(self._gif_durations):
                    delay = int(self._gif_durations[idx])
            except Exception:
                delay = 100
            # Schedule next frame using per-frame duration
            self._gif_anim_after_id = dlg.after(delay, animate, next_idx)

        # Start animation if frames present
        if self._gif_frames:
            animate(0)

        def on_close():
            # Stop animation timer if running
            try:
                if self._gif_anim_after_id:
                    dlg.after_cancel(self._gif_anim_after_id)
            except Exception:
                pass
            self._gif_anim_after_id = None
            try:
                dlg.grab_release()
            except Exception:
                pass
            dlg.destroy()

        # OK button
        btn = ttk.Button(frm, text="OK", command=on_close)
        btn.pack()

        dlg.protocol("WM_DELETE_WINDOW", on_close)
        self._center_child(dlg)
        dlg.wait_window(dlg)

    def _on_processing_done(self, running_dialog, result_holder):
        try:
            if running_dialog and running_dialog.winfo_exists():
                running_dialog.grab_release()
                running_dialog.destroy()
        except Exception:
            pass

        # Re-enable button
        self.select_btn.state(["!disabled"]) 

        res = result_holder.get("result")
        err = result_holder.get("error")
        if err:
            messagebox.showerror(APP_TITLE, f"Error: {err}")
            return
        if isinstance(res, dict):
            if "error" in res:
                messagebox.showerror(APP_TITLE, f"Error: {res.get('error')}")
                return
            rows = res.get("rows")
            try:
                rows_text = str(rows) if rows is not None else "unknown"
            except Exception:
                rows_text = "unknown"
            # Show custom dialog with dancing.gif
            self._show_rows_exported_dialog(rows_text)
        else:
            # Fallback: try to parse printed output would have been to stdout; but here we ran in-process.
            messagebox.showinfo(APP_TITLE, "Processing complete.")


def main():
    # Use Tk themed widgets
    try:
        from ctypes import windll
        windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass
    app = GPExportApp()
    app.mainloop()

if __name__ == "__main__":
    main()
