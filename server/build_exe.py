import subprocess
import os

def build_executable():
    python_exe = os.path.abspath(r"venv\Scripts\python.exe")
    script_path = os.path.abspath(r"venv\Scripts\main.py")
    dist_dir = os.path.abspath(r"venv\Scripts\dist")
    build_dir = os.path.abspath(r"venv\Scripts\build")

    cmd = [
        python_exe, "-m", "PyInstaller",
        "--onefile",
        script_path,
        "--distpath", dist_dir,
        "--workpath", build_dir,
        "--specpath", os.path.dirname(script_path)
    ]

    print("Building executable using PyInstaller...")
    subprocess.run(cmd, check=True)
    print(f"Executable built successfully at: {os.path.join(dist_dir, 'main.exe')}")

if __name__ == "__main__":
    build_executable()
