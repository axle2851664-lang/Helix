# Portable Mode

Built. Not yet tried with a real stick, since none can be plugged in where it is written.

## The requirement

Victor must run from a portable SSD or fast USB drive, and must keep working when
the drive letter changes — `E:\Victor` today, `F:\Victor` tomorrow.

**No drive letter may ever be hard-coded.** Not `C:\Users\...`, not `E:\`, not
anywhere in source, config or documentation as a functional path.

## Already in place

`vite.config.ts` sets `base: './'`. This is load-bearing, not cosmetic: absolute
asset paths would break both a moved portable drive and the Tauri WebView. Do not
change it without understanding both consequences.

## What goes on the disk

**Take It With You**, in the list on the left. You tick what goes, and what it would mean
to lose each thing is beside it (`src/portable/plan.ts`).

```
Victor/
├── Start Victor.cmd      double-click on Windows
├── start-victor.sh       on Linux or a Mac
├── app/
│   ├── windows-x64/      one for each kind of computer that has put
│   └── linux-x64/        its own there. None replaces another
├── data.victor.json      what you ticked
├── home/                 what he keeps, once he has been started from here
└── what-is-here.txt      for whoever finds it. Written last, so a folder
                          that has it is a finished copy
```

- **The program** is copied from a list of what belongs to it (`portable.rs`): the program,
  its DLLs and its `resources`. The whole folder used to be copied, and that had two
  faults. A file of keys beside the program would have gone with it. And under
  `npm run tauri:dev` the folder is many gigabytes of half-built parts, with a program in
  it that cannot run without the computer it was built on. That one is now refused, with
  what to do: `npm run tauri:build`, once.
- **It is copied on a thread of its own**, with how far it has got. The window used to stop
  answering for as long as it took.
- **Make it safe to take out** has Windows let go of the disk, if nothing has it open.

## On somebody else's computer

`stick.rs`. Victor knows that he is running from a disk by where his program is and by the
note beside it. Then:

- What he keeps, and what the browser inside him keeps, goes in `home/` on the disk.
- What was brought comes along by itself the first time, where there is nothing of yours
  there yet (`fromStick.ts`).
- Keys that are typed in are remembered until he is closed, and written nowhere.
- He does not sign in to Google, and does not start with Windows.
- He says what computer it is, and how large a model of its own it could run.

## What cannot be

- **It does not start by being plugged in.** Windows stopped that in 2011, because of a
  worm that spread so. You double-click one thing.
- **It is not signed**, so Windows and a Mac may warn about it.
- **A Mac build** needs a Mac to make it. The starter looks for one, should there ever be.

## Not tried

Starting from a real stick, letting go of one, and the finished build itself: only the
parts of them that do not need Windows have been run. Each was tested on its own, with a
pretend disk.
