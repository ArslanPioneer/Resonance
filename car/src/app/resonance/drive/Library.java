package app.resonance.drive;

import android.content.*;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.*;
import static android.provider.DocumentsContract.Document.*;

final class Library {
    static final class Song {
        Uri uri,cover;
        String album,artist,title,format;
        int number;
        long start=-1,end=-1,ms;
        boolean wav(){return start>=0&&format.startsWith("WAV");}
        String key(){return uri+"#"+start;}
        // The same document may be selected directly or through different parent trees.
        String removalKey(){
            Uri document=uri;
            try{
                document=DocumentsContract.buildDocumentUri(uri.getAuthority(),DocumentsContract.getDocumentId(uri));
            }catch(IllegalArgumentException ignored){}
            return document+"#"+start;
        }
        String albumKey(){return album+" / "+artist;}
    }
    static final class Entry{
        final Uri uri;final String name,ext;
        Entry(Uri uri,String name){
            this.uri=uri;this.name=name;
            ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
        }
        String base(){int dot=name.lastIndexOf('.');return dot>0?name.substring(0,dot):name;}
        boolean audio(){return ext.equals("wav")||ext.equals("flac");}
        boolean photo(){return ext.matches("jpg|jpeg|webp|png");}
        int rank(){return base().toLowerCase(Locale.ROOT).matches("cover|folder|front|封面")?0:1;}
    }
    static final class Node{
        final String id,name;
        Node(String id,String name){this.id=id;this.name=name;}
    }
    final ArrayList<Song> songs=new ArrayList<>();
    int skipped=0,cues=0;
    final ContentResolver resolver;
    Library(Context ctx){resolver=ctx.getContentResolver();}
    private String display(Uri uri){
        try(Cursor c=resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
            if(c!=null&&c.moveToFirst()&&c.getString(0)!=null)return c.getString(0);
        }catch(Exception ignored){}
        return "USB";
    }
    void scan(Uri tree,List<Uri> picked)throws IOException{
        if(tree==null){
            List<Entry> items=new ArrayList<>();
            for(Uri u:picked)items.add(new Entry(u,display(u)));
            collect("所選檔案",items);
        }else{
            String root=DocumentsContract.getTreeDocumentId(tree);
            ArrayDeque<Node> dirs=new ArrayDeque<>();
            dirs.add(new Node(root,display(DocumentsContract.buildDocumentUriUsingTree(tree,root))));
            HashSet<String> seen=new HashSet<>();
            while(!dirs.isEmpty()){
                if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                Node dir=dirs.removeFirst();
                if(!seen.add(dir.id))continue;
                List<Entry> items=new ArrayList<>();
                Uri children=DocumentsContract.buildChildDocumentsUriUsingTree(tree,dir.id);
                try(Cursor c=resolver.query(children,new String[]{COLUMN_DOCUMENT_ID,COLUMN_DISPLAY_NAME,COLUMN_MIME_TYPE},null,null,null)){
                    if(c==null)throw new IOException();
                    while(c.moveToNext()){
                        String name=c.getString(1),id=c.getString(0);
                        if(name==null||id==null||name.startsWith("."))continue;
                        if(MIME_TYPE_DIR.equals(c.getString(2)))dirs.add(new Node(id,name));
                        else items.add(new Entry(DocumentsContract.buildDocumentUriUsingTree(tree,id),name));
                    }
                }catch(Exception e){if(dir.id.equals(root))throw new IOException("請重新選擇 USB 資料夾");skipped++;continue;}
                collect(dir.name,items);
            }
        }
        songs.sort(Comparator.comparing((Song s)->s.album,String.CASE_INSENSITIVE_ORDER)
            .thenComparingInt(s->s.number).thenComparing(s->s.title,String.CASE_INSENSITIVE_ORDER));
    }
    byte[] text(Uri uri)throws IOException{
        try(InputStream stream=resolver.openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            if(stream==null)throw new IOException();
            byte[] buf=new byte[8192];
            int n;
            while((n=stream.read(buf))>0){
                if(out.size()+n>1048576)throw new IOException();
                out.write(buf,0,n);
            }
            return out.toByteArray();
        }
    }
    static int number(String s){
        if(s==null)return 0;
        int n=0;
        for(int i=0;i<s.length()&&i<6&&s.charAt(i)>='0'&&s.charAt(i)<='9';i++)n=n*10+s.charAt(i)-'0';
        return n;
    }
    static String value(String s,String fallback){return s==null||s.trim().isEmpty()?fallback:s.trim();}
    private Song info(Entry entry,String folder,Uri cover)throws IOException{
        Song s=new Song();s.uri=entry.uri;s.cover=cover;
        s.title=entry.base();s.album=folder;s.artist="";s.number=number(s.title);
        s.format=entry.ext.toUpperCase(Locale.ROOT);
        try(ParcelFileDescriptor fd=resolver.openFileDescriptor(entry.uri,"r")){
            if(fd==null)throw new IOException();
            if(entry.ext.equals("wav")){
                try(FileInputStream stream=new ParcelFileDescriptor.AutoCloseInputStream(fd.dup())){
                    Wave w=new Wave(stream.getChannel());
                    s.ms=(w.frames*1000+w.rate/2)/w.rate;
                    s.format+="  ·  "+(w.rate/1000.0)+" kHz  ·  "+w.bits+" bit";
                }
            }else{
                MediaMetadataRetriever metadata=new MediaMetadataRetriever();
                try{
                    metadata.setDataSource(fd.getFileDescriptor());
                    s.title=value(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE),s.title);
                    s.artist=value(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST),"");
                    s.album=value(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM),s.album);
                    s.ms=Long.parseLong(value(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION),"0"));
                    int index=number(metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER));
                    if(index>0)s.number=index;
                }finally{metadata.release();}
            }
        }
        return s;
    }
    void collect(String folder,List<Entry> items)throws IOException{
        items.sort(Comparator.comparing(e->e.name,String.CASE_INSENSITIVE_ORDER));
        Entry photo=null;
        Map<String,Entry> audio=new LinkedHashMap<>();
        Set<String> duplicate=new HashSet<>();
        for(Entry e:items){
            if(e.photo()&&(photo==null||e.rank()<photo.rank()))photo=e;
            if(e.audio()&&audio.put(e.name.toLowerCase(Locale.ROOT),e)!=null)duplicate.add(e.name.toLowerCase(Locale.ROOT));
        }
        Uri cover=photo==null?null:photo.uri;
        Set<Uri> split=new HashSet<>();
        for(Entry e:items){
            if(!e.ext.equals("cue"))continue;
            try{
                Cue sheet=Cue.parse(text(e.uri));
                for(Cue.Disc disc:sheet.files){
                    String key=disc.name.toLowerCase(Locale.ROOT);
                    Entry source=audio.get(key);
                    if(source==null||duplicate.contains(key)){skipped++;continue;}
                    if(split.contains(source.uri))continue;
                    Song original=info(source,folder,cover);
                    List<Cue.Cut> cuts=disc.cuts;
                    if(cuts.get(cuts.size()-1).frame*1000>=original.ms*75){skipped++;continue;}
                    for(int i=0;i<cuts.size();i++){
                        Cue.Cut c=cuts.get(i);Song s=new Song();s.uri=source.uri;s.cover=cover;
                        s.number=c.number;s.title=value(c.title,"Track "+c.number);
                        s.album=value(sheet.album,original.album);
                        s.artist=value(c.artist,value(sheet.artist,original.artist));
                        s.start=c.frame;s.end=i+1<cuts.size()?cuts.get(i+1).frame:-1;
                        s.ms=(s.end<0?original.ms:ms(s.end))-ms(s.start);
                        s.format=original.format+"  ·  CUE";
                        songs.add(s);cues++;
                    }
                    split.add(source.uri);
                }
            }catch(Exception bad){skipped++;}
        }
        for(Entry e:items){
            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
            if(!e.audio()||split.contains(e.uri))continue;
            try{songs.add(info(e,folder,cover));}catch(Exception bad){skipped++;}
        }
    }
    static long ms(long frames){return (frames*1000+37)/75;}
}
