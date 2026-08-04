import os
from pyshortcuts import make_shortcut

def create_shortcut():
    target_exe = os.path.abspath(r"venv\Scripts\dist\main.exe")

    if not os.path.exists(target_exe):
        raise FileNotFoundError(f"Target executable not found at: {target_exe}")

    make_shortcut(
        script=target_exe,
        name="MainApp",
        description="Shortcut for MainApp Executable",
        desktop=True,
        startmenu=True
    )
    print(f"Shortcut created successfully on Desktop and Start Menu for: {target_exe}")

if __name__ == "__main__":
    create_shortcut()
