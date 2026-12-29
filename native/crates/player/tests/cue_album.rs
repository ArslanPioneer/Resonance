use resonance_player::{Library, PlaylistEdit};
use std::path::PathBuf;
#[test]
#[ignore = "requires the local 咆哮 WAV+CUE album"]
fn cue_album() {
    let folder = PathBuf::from(std::env::var_os("RESONANCE_CUE").unwrap());
    let mut lib = Library::open(std::path::Path::new(":memory:")).unwrap();
    let (first, skipped) = lib.import(vec![folder.clone()]).unwrap();
    assert_eq!(skipped, 0);
    let tracks = lib.list().unwrap();
    assert_eq!(tracks.len(), 10);
    assert_eq!(first, tracks[0].id);
    let source = lib.album_source(first).unwrap();
    let book = source.booklet();
    assert!(book.intro.contains("迪克牛仔"), "{}", book.intro);
    assert_eq!(book.photos.len(), 12);
    assert!(book.photos.windows(2).all(|pair| pair[0] < pair[1]));
    assert_eq!(book.cover.as_deref(), Some("IMG_9648.jpg"));
    assert!(lib
        .choose_cover(first, Some("../other.jpg".into()))
        .is_err());
    lib.choose_cover(first, Some("IMG_9649.jpg".into()))
        .unwrap();
    assert_eq!(
        lib.album_source(first).unwrap().booklet().cover.as_deref(),
        Some("IMG_9649.jpg")
    );
    assert_eq!(tracks[0].title, "梦醒时分");
    assert_eq!(tracks[9].title, "原来你什么都不想要");
    let toc = [
        0, 20040, 41172, 66107, 88957, 108535, 131372, 153367, 179590, 198070, 219420,
    ];
    for (t, edge) in tracks.iter().zip(toc.windows(2)) {
        assert_eq!(t.album, "咆哮");
        assert_eq!(t.artist, "迪克牛仔");
        assert_eq!(t.cue_frame, Some(edge[0]));
        assert!((t.seconds - (edge[1] - edge[0]) as f64 / 75.).abs() < 0.002);
        assert_eq!(t.path, tracks[0].path);
        println!("{} {:.3} s", t.title, t.seconds);
    }
    let id = tracks[6].id;
    lib.like(id).unwrap();
    lib.playlists(Some(PlaylistEdit::Create {
        name: "試聽".into(),
        ids: vec![id],
    }))
    .unwrap();
    lib.import(vec![folder.join("迪克牛仔 - 咆哮.cue")])
        .unwrap();
    let rescanned = lib.list().unwrap();
    assert_eq!(rescanned.len(), 10);
    assert_eq!(rescanned[6].id, id);
    assert!(rescanned[6].liked);
    lib.set_removed(first, true).unwrap();
    lib.set_removed(id, true).unwrap();
    lib.import(vec![folder]).unwrap();
    let view = lib.catalog().unwrap();
    assert_eq!(view.removed.len(), 2);
    assert_eq!(view.tracks.len(), 8);
    assert_eq!(view.tracks[0].title, "哭不出来");
    assert_eq!(view.tracks[0].album_id, first);
    assert!(view.tracks.iter().all(|t| t.id != id && t.id != first));
    lib.set_removed(id, false).unwrap();
    assert!(lib.list().unwrap().iter().any(|t| t.id == id && t.liked));
}
