use resonance_player::Library;
use rodio::{Decoder, Source};
use std::{
    fs::File,
    path::{Path, PathBuf},
    time::Duration,
};

#[test]
fn stale_lesson_tags_are_hidden_and_cleaned_without_touching_audio() {
    // Use a legacy library with no actual audio required.
    let folder = std::env::temp_dir().join(format!(
        "resonance-view-{}-{}.sqlite3",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let legacy = Library::open(&folder).unwrap();
    let sql = rusqlite::Connection::open(&folder).unwrap();
    sql.execute_batch("INSERT INTO songs(id,path,folder,album,artist,title,disc,sequence,seconds,format,liked) VALUES
 (1,'雅思真题/Test1/Test1.Section2.mp3','雅思真题/Test1','Î´Öª³ªÆ¬¼¯','WWW.IELTSCHN.COM','no title',1,1,55,'MP3',0),
 (2,'Music/迷藏/曲目.FLAC','Music/迷藏','迷藏','梁博','曲目',1,1,200,'FLAC',1),
 (3,'Music/Live/song.ogg','Music/Live','Live','Sigur Rós','Test',1,1,50,'OGG',0),
 (4,'Music/Live/song.mp3','Music/Live','Live','Sigur Rós','Test',1,2,50,'MP3',0);").unwrap();
    assert_eq!(
        legacy
            .list()
            .unwrap()
            .iter()
            .map(|t| t.id)
            .collect::<Vec<_>>(),
        vec![4, 2]
    );
    assert_eq!(legacy.catalog().unwrap().lesson_count, 1);
    let mut prefs = resonance_player::Filters::default();
    prefs.lessons = true;
    prefs.formats = vec!["mp3".into()];
    legacy.set_filters(&prefs).unwrap();
    let reopened = Library::open(&folder).unwrap().catalog().unwrap();
    assert_eq!(reopened.filters, prefs);
    assert_eq!(reopened.tracks.len(), 2);
    assert_eq!(reopened.tracks[0].artist, "Sigur Rós");
    let lesson = reopened.tracks.iter().find(|t| t.id == 1).unwrap();
    assert_eq!(
        (&*lesson.title, &*lesson.artist, &*lesson.album),
        ("Test1.Section2", "", "Test1")
    );
    prefs.formats.clear();
    assert!(legacy.set_filters(&prefs).is_err());
    legacy.set_filters(&Default::default()).unwrap();
    assert!(legacy.list().unwrap().iter().any(|t| t.id == 2 && t.liked));
    assert_eq!(
        sql.query_row("select count(*) from songs", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        4
    );
    drop(sql);
    drop(legacy);
    std::fs::remove_file(folder).unwrap();
}

#[test]
fn bad_import_leaves_database_unchanged() {
    let mut db = Library::open(Path::new(":memory:")).unwrap();
    assert!(db.import(vec![PathBuf::from("absent-file.flac")]).is_err());
    assert!(db.list().unwrap().is_empty());
    assert!(db.last().is_none());
}

#[test]
#[ignore = "requires RESONANCE_TEST_ALBUM pointing to a local FLAC album"]
fn full_album() {
    let folder = PathBuf::from(std::env::var_os("RESONANCE_TEST_ALBUM").unwrap());
    let mut db = Library::open(Path::new(":memory:")).unwrap();
    db.set_filters(&resonance_player::Filters {
        formats: vec!["mp3".into()],
        lessons: false,
    })
    .unwrap();
    assert!(db.import(vec![folder.clone()]).is_err());
    assert_eq!(db.catalog().unwrap().total, 0);
    db.set_filters(&Default::default()).unwrap();
    let (_id, skipped) = db.import(vec![folder.clone()]).unwrap();
    assert_eq!(skipped, 0);
    let tracks = db.list().unwrap();
    assert!(!tracks.is_empty());
    if let Ok(count) = std::env::var("RESONANCE_TEST_COUNT") {
        assert_eq!(tracks.len(), count.parse::<usize>().unwrap())
    }
    db.like(tracks[0].id).unwrap();
    db.remember(tracks.last().unwrap().id).unwrap();
    db.import(vec![folder]).unwrap();
    let again = db.list().unwrap();
    assert_eq!(again.len(), tracks.len());
    assert!(again[0].liked);
    assert_eq!(Some(again.last().unwrap().id), db.last());
    for track in &tracks {
        assert_eq!(track.album_id, tracks[0].album_id);
        let input = || Decoder::try_from(File::open(&track.path).unwrap()).unwrap();
        let mut decoder = input();
        let hz = decoder.sample_rate();
        let channels = decoder.channels();
        let mut count = 0_u64;
        let mut peak = 0.0_f32;
        for sample in &mut decoder {
            assert!(sample.is_finite());
            count += 1;
            peak = peak.max(sample.abs());
        }
        assert!(peak > 0.);
        let seconds = count as f64 / (hz as f64 * channels as f64);
        println!(
            "{} | {} | {} frames | {:.4}s",
            track.title,
            track.format,
            count / channels as u64,
            seconds
        );
        assert!((seconds - track.seconds).abs() < 0.01);
        let mut seek = input();
        seek.try_seek(Duration::from_secs_f64(seconds / 2.))
            .unwrap();
        assert!(seek.take(8192).any(|v| v.abs() > 0.));
    }
}
